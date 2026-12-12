import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

// Contract tests for SF-2 (specs/ship-fast.md): release.yml's `supabase` job. Text checks, like
// config-traps.test.ts: the repo has no YAML parser.
const root = path.resolve(import.meta.dirname, "../..");
const release = fs.readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8");

// Comments may say anything; the checks are about what runs.
const code = (text: string) =>
  text
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n");

/** One job of a workflow: from `  <name>:` to the next job at the same indent. */
function job(text: string, name: string): string {
  const jobs = code(text).split(/\njobs:\n/)[1] ?? "";
  const start = jobs.search(new RegExp(`^  ${name}:\\s*$`, "m"));
  if (start < 0) return "";
  const rest = jobs.slice(start);
  const next = rest.slice(1).search(/^  [A-Za-z0-9_-]+:\s*$/m);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** The job's `needs`, as a list, from `needs: x` or `needs: [x, y]`. */
function needs(block: string): string[] {
  const m = /^ {4}needs:\s*(.+)$/m.exec(block);
  if (!m) return [];
  return m[1]
    .replace(/[[\]]/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The job's `if`, joined onto one line (it may be a `>-` block). */
function condition(block: string): string {
  const lines = block.split("\n");
  const i = lines.findIndex((l) => /^ {4}if:/.test(l));
  if (i < 0) return "";
  const out = [lines[i].replace(/^ {4}if:\s*(>-|\|)?/, "")];
  for (const l of lines.slice(i + 1)) {
    if (!/^ {6,}/.test(l)) break;
    out.push(l.trim());
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

describe("release.yml: supabase job gates web, mcp, desktop", () => {
  const resolve = job(release, "resolve");
  const supabase = job(release, "supabase");

  it("resolve decides whether the release needs it, with db-release.ts plan", () => {
    expect(resolve).toMatch(/^\s+supabase:\s*\$\{\{\s*steps\.[\w-]+\.outputs\.supabase\s*\}\}/m);
    expect(resolve).toMatch(/^\s+base:\s*\$\{\{\s*steps\.[\w-]+\.outputs\.base\s*\}\}/m);
    expect(resolve).toMatch(/bun scripts\/release\/db-release\.ts plan\b/);
  });

  it("runs after resolve, only when needed, in the supabase-production environment", () => {
    expect(supabase).not.toBe("");
    expect(needs(supabase)).toEqual(["resolve"]);
    // A job-level `if`: when it's false the job is skipped before its environment asks anyone.
    expect(condition(supabase)).toContain("needs.resolve.outputs.supabase == 'true'");
    expect(supabase).toMatch(/^ {4}environment:\s*supabase-production\s*$/m);
  });

  it("applies and deploys with db-release.ts from the commit resolve checked", () => {
    expect(supabase).toMatch(/bun scripts\/release\/db-release\.ts apply\b/);
    expect(supabase).toContain("needs.resolve.outputs.sha");
    expect(supabase).toContain("needs.resolve.outputs.base");
    expect(supabase).toMatch(
      /SUPABASE_ACCESS_TOKEN:\s*\$\{\{\s*secrets\.SUPABASE_ACCESS_TOKEN\s*\}\}/,
    );
    expect(supabase).toMatch(/uses:\s*supabase\/setup-cli@[0-9a-f]{40}/);
    expect(supabase).toMatch(/uses:\s*oven-sh\/setup-bun@[0-9a-f]{40}/);
  });

  // The steps of a job, each from its `- name:`/`- uses:` line to the next step.
  const steps = (block: string) => block.split(/\n(?=\s+- (?:name|uses|id):)/);

  it("refuses to apply unless supabase-production requires a reviewer", () => {
    // A job naming a missing environment creates it with no rules: a secret added to that one
    // later would let CI write to prod with no approval.
    const all = steps(supabase);
    const check = all.findIndex((s) => s.includes("environments/supabase-production"));
    const apply = all.findIndex((s) => /db-release\.ts apply\b/.test(s));
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(apply);
    expect(all[check]).toContain("required_reviewers");
  });

  it("gives the Supabase token to the apply step alone", () => {
    const withToken = steps(supabase).filter((s) => s.includes("SUPABASE_ACCESS_TOKEN"));
    expect(withToken).toHaveLength(1);
    expect(withToken[0]).toMatch(/db-release\.ts apply\b/);
  });

  it("gives the session pooler URL (it holds the database password) to the apply step alone", () => {
    const withUrl = steps(supabase).filter((s) => s.includes("SUPABASE_DB_URL"));
    expect(withUrl).toHaveLength(1);
    expect(withUrl[0]).toMatch(/db-release\.ts apply\b/);
    expect(withUrl[0]).toMatch(/SUPABASE_DB_URL:\s*\$\{\{\s*secrets\.SUPABASE_DB_URL\s*\}\}/);
    // The CLI lets TLS fall back to plaintext unless told otherwise (validator, #1076).
    expect(withUrl[0]).toMatch(/PGSSLMODE:\s*require\b/);
  });

  it("plans from production web's build only when it is a commit hash", () => {
    expect(resolve).toContain("app.moduo.app/config.json");
    expect(resolve).toMatch(/\^\[0-9a-f\]\{7,40\}\$/);
  });

  it("is the only job that names supabase-production or the Supabase secrets", () => {
    for (const other of ["resolve", "web", "mcp", "desktop", "notes"]) {
      const block = job(release, other);
      expect(block).not.toContain("supabase-production");
      expect(block).not.toContain("SUPABASE_ACCESS_TOKEN");
      expect(block).not.toContain("SUPABASE_DB_PASSWORD");
      expect(block).not.toContain("SUPABASE_DB_URL");
    }
  });

  for (const name of ["web", "mcp", "desktop"]) {
    it(`${name} needs it, and runs when it succeeded or was skipped`, () => {
      const block = job(release, name);
      expect(block).not.toBe("");
      expect(needs(block)).toContain("resolve");
      expect(needs(block)).toContain("supabase");
      const cond = condition(block);
      // A skipped `needs` skips the job too unless its `if` has a status function.
      expect(cond).toMatch(/!cancelled\(\)|always\(\)/);
      expect(cond).toContain("needs.resolve.result == 'success'");
      expect(cond).toContain("needs.supabase.result == 'success'");
      expect(cond).toContain("needs.supabase.result == 'skipped'");
      expect(cond).not.toMatch(/needs\.supabase\.result\s*!=/);
    });
  }

  it("desktop still builds only when resolve says so", () => {
    expect(condition(job(release, "desktop"))).toContain("needs.resolve.outputs.desktop == 'true'");
  });
});

// Contract tests for SF-4 (specs/ship-fast.md): signed OTA UI bundles are built and published by
// the shared workflow _publish-bundle.yml, from release.yml after the web canary and from
// app-staging.yml after the staging deploy.
const read = (rel: string) => {
  const file = path.join(root, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};
const publishBundle = read(".github/workflows/_publish-bundle.yml");
const appStaging = read(".github/workflows/app-staging.yml");
const desktopRelease = read(".github/workflows/_desktop-release.yml");
const rollout = read(".github/workflows/desktop-rollout.yml");

describe("release.yml: bundle publishes after web", () => {
  const bundle = job(release, "bundle");

  it("runs the shared bundle workflow for production, from the commit resolve checked", () => {
    expect(bundle).not.toBe("");
    expect(bundle).toMatch(/uses:\s*\.\/\.github\/workflows\/_publish-bundle\.yml/);
    expect(bundle).toMatch(/channel:\s*production\b/);
    expect(bundle).toMatch(/ref:\s*\$\{\{\s*needs\.resolve\.outputs\.sha\s*\}\}/);
    expect(bundle).toMatch(/web_origin:\s*"?https:\/\/app\.moduo\.app"?/);
    expect(bundle).toMatch(/secrets:\s*inherit/);
  });

  it("waits for the web canary and publishes only when it succeeded", () => {
    expect(needs(bundle)).toContain("resolve");
    expect(needs(bundle)).toContain("web");
    expect(condition(bundle)).toContain("needs.web.result == 'success'");
  });
});

describe("_publish-bundle.yml: build and sign apart from the upload", () => {
  const build = job(publishBundle, "build");
  const publish = job(publishBundle, "publish");

  it("is a reusable workflow with a channel, a ref and the desktop build's public values", () => {
    expect(publishBundle).toMatch(/^on:\s*\n\s+workflow_call:/m);
    for (const input of ["channel", "ref", "web_origin", "staging_portal", "desktop_channel"]) {
      expect(publishBundle).toMatch(new RegExp(`^\\s{6}${input}:\\s*$`, "m"));
    }
  });

  it("builds a desktop-target UI, never the web build", () => {
    expect(build).toMatch(/build:desktop|MODUO_TARGET=desktop/);
    expect(build).not.toMatch(/build:web|dist\/web/);
    expect(build).toMatch(/MODUO_BUNDLE_BUILD/);
    // The desktop build's public values, as the native build passes them.
    for (const name of [
      "PUBLIC_SUPABASE_URL",
      "PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "PUBLIC_WEB_ORIGIN",
      "PUBLIC_STAGING_PORTAL",
      "PUBLIC_DESKTOP_CHANNEL",
    ]) {
      expect(build).toContain(name);
    }
  });

  it("writes the built-in manifest, then packs and signs in desktop-signing", () => {
    expect(build).toMatch(/^ {4}environment:\s*desktop-signing\s*$/m);
    const builtin = build.search(/ota-manifest\.ts builtin\b/);
    const pack = build.search(/ota-manifest\.ts pack\b/);
    expect(builtin).toBeGreaterThan(-1);
    expect(pack).toBeGreaterThan(builtin);
    expect(build).toContain("secrets.MODUO_OTA_KEY_PRODUCTION");
    expect(build).toContain("secrets.MODUO_OTA_KEY_STAGING");
    expect(build).not.toContain("CLOUDFLARE_API_TOKEN");
  });

  it("uploads in cloudflare-deploy after verifying against the shell's key, pointer last", () => {
    expect(needs(publish)).toContain("build");
    expect(publish).toMatch(/^ {4}environment:\s*cloudflare-deploy\s*$/m);
    expect(publish).toMatch(/ota-manifest\.ts verify\b/);
    expect(publish).toContain("CLOUDFLARE_API_TOKEN");
    expect(publish).not.toContain("MODUO_OTA_KEY");
    // Files under bundles/<build>/ first, then the channel pointer, which only moves forward.
    const files = publish.search(/bundles\//);
    const pointer = publish.lastIndexOf("bundle.json");
    expect(files).toBeGreaterThan(-1);
    expect(pointer).toBeGreaterThan(files);
    expect(publish).toMatch(/r2 object get[^\n]*bundle\.json|bundle\.json[^\n]*r2 object get/);
  });

  it("only the build job ever sees the OTA signing keys", () => {
    const dir = path.join(root, ".github/workflows");
    for (const name of fs.readdirSync(dir)) {
      const text = code(fs.readFileSync(path.join(dir, name), "utf8"));
      if (name === "_publish-bundle.yml") {
        expect(code(publishBundle).replace(build, "")).not.toContain("MODUO_OTA_KEY");
      } else {
        expect(text).not.toContain("MODUO_OTA_KEY");
      }
    }
  });
});

describe("app-staging.yml: staging publishes a bundle after its deploy", () => {
  const bundle = job(appStaging, "bundle");

  it("runs the shared workflow for staging from the deployed commit", () => {
    expect(bundle).not.toBe("");
    expect(needs(bundle)).toContain("deploy");
    expect(bundle).toMatch(/uses:\s*\.\/\.github\/workflows\/_publish-bundle\.yml/);
    expect(bundle).toMatch(/channel:\s*staging\b/);
    expect(bundle).toMatch(/ref:\s*\$\{\{\s*github\.event\.workflow_run\.head_sha\s*\}\}/);
    expect(bundle).toMatch(/web_origin:\s*"?https:\/\/app\.staging\.moduo\.app"?/);
    expect(bundle).toMatch(/staging_portal:\s*true/);
    expect(bundle).toMatch(/secrets:\s*inherit/);
  });
});

describe("_desktop-release.yml: the built-in UI carries its bundle manifest", () => {
  for (const name of ["build-mac", "build-windows"]) {
    it(`${name} bakes MODUO_BUNDLE_BUILD and writes bundle-manifest.json before tauri build`, () => {
      const block = job(desktopRelease, name);
      expect(block).not.toBe("");
      expect(block).toContain("MODUO_BUNDLE_BUILD");
      const web = block.search(/bash -c "\$WEB_BUILD"/);
      const builtin = block.search(/ota-manifest\.ts builtin\b/);
      const tauri = block.search(/tauri build/);
      expect(web).toBeGreaterThan(-1);
      expect(builtin).toBeGreaterThan(web);
      expect(tauri).toBeGreaterThan(builtin);
    });
  }
});

describe("desktop-rollout.yml: bundle rollout, pause and revoke apart from native", () => {
  it("takes a kind, native, bundle or app, and writes the matching key", () => {
    expect(rollout).toMatch(/^\s{6}kind:\s*$/m);
    expect(rollout).toMatch(/options:\s*\[\s*native\s*,\s*bundle\s*,\s*app\s*\]/);
    expect(code(rollout)).toContain("channel:$CHANNEL");
    expect(code(rollout)).toContain("bundle:$CHANNEL");
  });

  it("can revoke a bundle build", () => {
    expect(rollout).toMatch(/^\s{6}revoke:\s*$/m);
    expect(code(rollout)).toContain("bundle-revoked:$CHANNEL");
  });
});

// ND-4 (specs/native-distribution.md, AC5): kind `app` sets Moduo Native's rollout, pause and
// revoked list, apart from the Tauri app's.
describe("desktop-rollout.yml: kind app for Moduo Native", () => {
  it("writes native:<channel> for kind app", () => {
    expect(code(rollout)).toMatch(/app\)\s*KEY="native:\$CHANNEL"/);
  });

  it("revokes an app build into native-revoked:<channel>, and a bundle build as before", () => {
    const run = code(rollout);
    expect(run).toMatch(/app\)\s*LIST_KEY="native-revoked:\$CHANNEL"/);
    expect(run).toMatch(/bundle\)\s*LIST_KEY="bundle-revoked:\$CHANNEL"/);
    expect(run).not.toContain("revoke is for kind bundle only");
  });
});

// SF-4 review follow-ups (validator, 2026-11-30).
describe("SF-4 guards", () => {
  it("production is never signed with the staging key", () => {
    const key = /MODUO_OTA_KEY:\s*(.+)$/m.exec(code(job(publishBundle, "build")))?.[1] ?? "";
    expect(key).toContain("inputs.channel == 'production' && secrets.MODUO_OTA_KEY_PRODUCTION");
    // An unset production secret must not fall through to the staging one.
    expect(key).not.toMatch(/MODUO_OTA_KEY_PRODUCTION\s*\|\|\s*secrets\.MODUO_OTA_KEY_STAGING/);
    expect(key).toMatch(/inputs\.channel == 'staging' && secrets\.MODUO_OTA_KEY_STAGING/);
  });

  it("stamps the bundle build from the commit's time, the same in the native build", () => {
    expect(code(job(publishBundle, "build"))).toContain(
      'MODUO_BUNDLE_BUILD="$(git log -1 --format=%ct HEAD)"',
    );
    for (const name of ["build-mac", "build-windows"]) {
      expect(job(desktopRelease, name)).toContain(
        'MODUO_BUNDLE_BUILD="$(git log -1 --format=%ct HEAD)"',
      );
    }
    expect(code(publishBundle)).not.toContain("date +%s");
  });

  it("publishes nothing when the pointer is at or past the build, and stops on a failed read", () => {
    const publish = code(job(publishBundle, "publish"));
    const check = publish.search(/-le "\$CURRENT"/);
    const firstPut = publish.search(/r2 object put[^\n]*bundles\//);
    expect(check).toBeGreaterThan(-1);
    expect(firstPut).toBeGreaterThan(check);
    expect(publish).not.toMatch(/bundle\.json[^\n]*\|\|\s*true/);
  });

  it("a revoke run touches only the revoked list, refuses a pause, and never drops the list on a read error", () => {
    const run = code(rollout);
    expect(run).toMatch(/\[ "\$PAUSED" = false \]/);
    // The settings put happens only on the branch without a revoke.
    const put = run.search(/kv key put[^\n]*"\$KEY"/);
    const noRevoke = run.search(/if \[ -z "\$REVOKE" \]; then/);
    expect(noRevoke).toBeGreaterThan(-1);
    expect(put).toBeGreaterThan(noRevoke);
    expect(run).toMatch(/exit 0\s*\n\s*fi[\s\S]*bundle-revoked/);
    expect(run).not.toMatch(/kv key get[^\n]*\|\|\s*true/);
  });
});

// Contract tests for SF-6 (specs/ship-fast.md, AC14): UI-only releases build no native app.
describe("release.yml: native build skipped for UI-only", () => {
  const resolve = job(release, "resolve");

  it("resolve decides with desktop-needed.ts, from the live production version", () => {
    expect(resolve).toMatch(/bun scripts\/release\/desktop-needed\.ts\b/);
    expect(resolve).toMatch(/^\s+desktop:\s*\$\{\{\s*steps\.desktop\.outputs\.desktop\s*\}\}/m);
    // The UI paths no longer decide it inline.
    expect(resolve).not.toMatch(/paths=\(apps\/app /);
  });

  it("the bundle still publishes after web whether or not the native app builds", () => {
    const bundle = job(release, "bundle");
    expect(condition(bundle)).not.toContain("outputs.desktop");
  });
});
// VER-2 (specs/calver.md) AC5 and AC7: calendar versions through the desktop build and the GitHub
// release. MSI can't carry a 2026.x version (its major is at most 255), so no build makes one.
describe("VER-2: calendar versions in the release pipeline", () => {
  const tauri = JSON.parse(
    fs.readFileSync(path.join(root, "apps/desktop/src-tauri/tauri.conf.json"), "utf8"),
  ) as { bundle: { targets: unknown } };

  it("a local build makes no MSI, and Windows ships NSIS", () => {
    const targets = tauri.bundle.targets;
    expect(Array.isArray(targets)).toBe(true);
    expect(targets as string[]).not.toContain("msi");
    expect(targets as string[]).toContain("nsis");
    expect(targets as string[]).toContain("dmg");
    const windows = job(desktopRelease, "build-windows");
    expect(windows).toMatch(/--bundles nsis/);
    expect(windows).not.toMatch(/\bmsi\b/);
  });

  it("a production Mac build stamps the build number from version.mjs build; staging none", () => {
    const mac = job(desktopRelease, "build-mac");
    expect(mac).toMatch(/version\.mjs build/);
    expect(mac).toMatch(/bundleVersion/);
    // Only production: an rc version is no calendar version and has no build number.
    expect(mac).toMatch(
      /inputs\.channel == 'production'|CHANNEL" = production|channel }} = production/,
    );
  });

  it("the GitHub release is titled with the app version, on the tag that shipped", () => {
    const notes = job(release, "notes");
    expect(notes).toMatch(/VERSION: \$\{\{ needs\.resolve\.outputs\.version \}\}/);
    expect(notes).toMatch(/--title "Moduo \$VERSION"/);
    expect(code(release)).toMatch(/check-tag\.sh "\$TAG"/);
  });
});

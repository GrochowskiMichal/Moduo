import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

// Contract tests for ND-5 (specs/native-distribution.md, AC6): the Moduo Native staging pipeline.
// _native-release.yml builds, signs, notarizes and publishes; native-release.yml runs it on a push
// to mike or develop touching apps/native. pick-runner and mac-watchdog live once in
// _pick-mac-runner.yml, called by both the Tauri and the native pipeline. Text checks, like
// config-traps.test.ts: the repo has no YAML parser. Workflows only really run from mike, so the
// first run is the live check (the post-publish checks step).
const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => {
  const file = path.join(root, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};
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

function needs(block: string): string[] {
  const m = /^ {4}needs:\s*(.+)$/m.exec(block);
  if (!m) return [];
  return m[1]!
    .replace(/[[\]]/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function condition(block: string): string {
  const lines = block.split("\n");
  const i = lines.findIndex((l) => /^ {4}if:/.test(l));
  if (i < 0) return "";
  const out = [lines[i]!.replace(/^ {4}if:\s*(>-|\|)?/, "")];
  for (const l of lines.slice(i + 1)) {
    if (!/^ {6,}/.test(l)) break;
    out.push(l.trim());
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/** The steps of a job, each from its `- name:`/`- uses:` line to the next step. */
const steps = (block: string) => block.split(/\n(?=\s+- (?:name|uses|id):)/);

const W = ".github/workflows";
const picker = read(`${W}/_pick-mac-runner.yml`);
const desktop = read(`${W}/_desktop-release.yml`);
const shared = read(`${W}/_native-release.yml`);
const caller = read(`${W}/native-release.yml`);
const notarize = read("scripts/ci-macos-notarize.sh");

describe("_pick-mac-runner.yml: one runner choice for both Mac pipelines", () => {
  it("is a reusable workflow that outputs the runner and whether it is the Mac", () => {
    expect(picker).toMatch(/^on:\s*\n\s+workflow_call:/m);
    expect(picker).toMatch(/^ {6}runner:\s*$/m);
    expect(picker).toMatch(/^ {6}self_hosted:\s*$/m);
  });

  it("keeps the rules of who may use the Mac", () => {
    const body = code(picker);
    expect(body).toContain("push:refs/heads/develop | push:refs/heads/mike | push:refs/tags/v*)");
    expect(body).toContain('[ "$ACTOR" = "$OWNER" ]');
    expect(body).toContain('[ "$GITHUB_RUN_ATTEMPT" = 1 ] || pick macos-latest');
    expect(body).toContain('[ -n "$GH_TOKEN" ] || pick macos-latest');
    expect(body).toContain("GH_TOKEN: ${{ secrets.RUNNER_STATUS_TOKEN }}");
    expect(body).toContain('["self-hosted", "macos", "arm64", "moduo-mac"]');
    // The environment is the gate that stops a task branch before it queues a signed build.
    expect(body).toMatch(/^ {4}environment: desktop-signing\s*$/m);
  });

  it("keeps the watchdog: 36 polls of the build job, then cancel the run", () => {
    const body = code(picker);
    expect(body).toContain("for _ in $(seq 1 36); do");
    expect(body).toContain('gh run cancel "$GITHUB_RUN_ID"');
    expect(body).toMatch(/permissions:\s*\n\s+actions: write/);
    expect(body).toContain("WAIT_FOR_WEB");
  });
});

describe("_desktop-release.yml: calls the shared picker, unchanged otherwise", () => {
  const pick = job(desktop, "pick-runner");
  const watchdog = job(desktop, "mac-watchdog");
  const build = job(desktop, "build-mac");

  it("no longer carries its own copy of the choice or the watchdog", () => {
    expect(code(desktop)).not.toContain("actions/runners?per_page");
    expect(code(desktop)).not.toContain("gh run cancel");
  });

  it("pick-runner runs the shared workflow, in parallel with version", () => {
    expect(pick).toMatch(/uses: \.\/\.github\/workflows\/_pick-mac-runner\.yml/);
    expect(pick).toMatch(/secrets: inherit/);
    expect(needs(pick)).toEqual([]);
  });

  it("mac-watchdog still waits for version and pick-runner, only for a first attempt on the Mac", () => {
    expect(watchdog).toMatch(/uses: \.\/\.github\/workflows\/_pick-mac-runner\.yml/);
    expect(needs(watchdog)).toEqual(["version", "pick-runner"]);
    expect(condition(watchdog)).toBe(
      "needs.pick-runner.outputs.self_hosted == 'true' && github.run_attempt == '1'",
    );
    expect(watchdog).toMatch(/actions: write/);
    expect(watchdog).toMatch(/wait_for_web: \$\{\{ inputs\.wait_for_web \}\}/);
    expect(watchdog).toMatch(/secrets: inherit/);
  });

  it("build-mac still picks its runner the same way", () => {
    expect(build).toContain(
      "runs-on: ${{ fromJSON(github.run_attempt == '1' && needs.pick-runner.outputs.runner || '\"macos-latest\"') }}",
    );
    expect(needs(build)).toEqual(["version", "pick-runner"]);
  });

  it("still waits on the Tauri .dmg by its own name", () => {
    expect(code(desktop)).toContain('ci-macos-notarize.sh wait-all "$RUNNER_TEMP/mac"');
    expect(code(desktop)).not.toContain("Moduo-Native");
  });
});

describe("ci-macos-notarize.sh: the stapled .dmg's name is an argument", () => {
  it("wait-all takes the .dmg's name, Moduo_universal.dmg when left out", () => {
    expect(notarize).toMatch(/dmg="\$\{2:-Moduo_universal\.dmg\}"/);
    expect(notarize).toContain('"$dir/$dmg"');
    expect(code(notarize)).not.toContain('"$dir/Moduo_universal.dmg"');
  });
});

describe("native-release.yml: staging on a push that touches apps/native", () => {
  it("runs on pushes to mike and develop under apps/native, and by hand", () => {
    const on = caller.split(/\nconcurrency:/)[0] ?? "";
    expect(on).toMatch(/workflow_dispatch:/);
    expect(on).toMatch(/push:\s*\n\s+branches:\s*\n\s+- mike\s*\n\s+- develop/);
    expect(on).toMatch(/paths:\s*\n\s+- "apps\/native\/\*\*"/);
    expect(on).not.toMatch(/pull_request|schedule/);
  });

  it("a newer push cancels an older staging build", () => {
    expect(caller).toMatch(
      /concurrency:\s*\n\s+group: native-release-staging\s*\n\s+cancel-in-progress: true/,
    );
  });

  it("calls the shared workflow for staging with secrets: inherit and actions: write", () => {
    const release = job(caller, "release");
    expect(release).toMatch(/uses: \.\/\.github\/workflows\/_native-release\.yml/);
    expect(release).toMatch(/channel: staging\b/);
    expect(release).toMatch(/secrets: inherit/);
    expect(release).toMatch(/actions: write/);
  });
});

describe("_native-release.yml: build, sign, notarize, symbols, publish", () => {
  const version = job(shared, "version");
  const pick = job(shared, "pick-runner");
  const watchdog = job(shared, "mac-watchdog");
  const build = job(shared, "build-native");
  const notary = job(shared, "notarize-native");
  const symbols = job(shared, "symbols");
  const publish = job(shared, "publish");

  it("is a reusable workflow with a channel input", () => {
    expect(shared).toMatch(/^on:\s*\n\s+workflow_call:/m);
    expect(shared).toMatch(/^ {6}channel:\s*$/m);
  });

  it("numbers the build by the commit's time and versions it with version.mjs", () => {
    expect(version).toContain("git log -1 --format=%ct HEAD");
    expect(version).toMatch(/version\.mjs desktop "\$CHANNEL" "\$RUN_NUMBER"/);
    expect(version).not.toContain("date +%s");
  });

  it("skips the build when the channel already has this build or a newer one", () => {
    expect(version).toMatch(/native-publish\.ts current\b/);
    expect(condition(build)).toContain("needs.version.outputs.needed == 'true'");
    expect(condition(watchdog)).toContain("needs.version.outputs.needed == 'true'");
  });

  it("picks the Mac through the shared workflow, watching its own build job", () => {
    expect(pick).toMatch(/uses: \.\/\.github\/workflows\/_pick-mac-runner\.yml/);
    expect(watchdog).toMatch(/uses: \.\/\.github\/workflows\/_pick-mac-runner\.yml/);
    expect(watchdog).toMatch(/build_job: build-native\b/);
    expect(condition(watchdog)).toContain("needs.pick-runner.outputs.self_hosted == 'true'");
    expect(condition(watchdog)).toContain("github.run_attempt == '1'");
    expect(build).toContain(
      "runs-on: ${{ fromJSON(github.run_attempt == '1' && needs.pick-runner.outputs.runner || '\"macos-latest\"') }}",
    );
  });

  it("builds in desktop-signing with the runner's keychain or an imported certificate", () => {
    expect(build).toMatch(/^ {4}environment: desktop-signing\s*$/m);
    const all = steps(build);
    const own = all.find(
      (s) =>
        /if: runner\.environment == 'self-hosted'/.test(s) && s.includes("MODUO_SIGNING_KEYCHAIN"),
    );
    const imported = all.find(
      (s) => /if: runner\.environment != 'self-hosted'/.test(s) && s.includes("APPLE_CERTIFICATE"),
    );
    expect(own).toBeDefined();
    expect(imported).toBeDefined();
    // A codesign that would wait on a prompt fails in 90 s instead of hanging the build.
    for (const s of [own!, imported!]) expect(s).toContain("alarm 90");
    expect(build).toContain("ci-macos-notarize.sh check");
  });

  it("fails loudly when the native and desktop toolchain pins differ", () => {
    expect(build).toContain("apps/native/rust-toolchain.toml");
    expect(build).toContain("apps/desktop/src-tauri/rust-toolchain.toml");
  });

  it("bundles each arch and the universal app with the Developer ID, for the channel", () => {
    for (const arch of ["--arch aarch64", "--arch x86_64", "--universal"]) {
      expect(build).toMatch(
        new RegExp(
          `native:bundle ${arch}[^\\n]*--sign "\\$APPLE_SIGNING_IDENTITY"[^\\n]*--channel`,
        ),
      );
    }
    // MODUO_BUILD is the build number in bundle.ts, not a commit sha.
    expect(build).toMatch(/MODUO_BUILD: \$\{\{ needs\.version\.outputs\.build \}\}/);
    expect(build).toContain("MODUO_GIT_SHA");
    expect(build).toContain("PUBLIC_SUPABASE_URL");
    expect(build).toContain("PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(build).toMatch(/PUBLIC_POSTHOG_KEY: \$\{\{ vars\.PUBLIC_POSTHOG_KEY/);
  });

  it("zips each arch with ditto --keepParent and makes a UDZO .dmg of the universal app", () => {
    expect(build).toMatch(/ditto -c -k --keepParent/);
    expect(build).toMatch(/hdiutil create[^\n]*-format UDZO/);
    expect(build).toContain("Moduo-Native_$arch.zip");
    expect(build).toContain("Moduo-Native.dmg");
    expect(build).toMatch(/codesign --verify --deep --strict/);
  });

  it("notarizes all three and staples the .dmg by its name", () => {
    const submit = build.search(/ci-macos-notarize\.sh submit/);
    expect(submit).toBeGreaterThan(-1);
    expect(build).toMatch(/ci-macos-notarize\.sh wait-all "[^"]+" Moduo-Native\.dmg/);
    expect(notary).toMatch(/ci-macos-notarize\.sh wait-all [^\n]* Moduo-Native\.dmg/);
    expect(condition(notary)).toContain("needs.build-native.outputs.stapled == 'false'");
    expect(notary).toMatch(/runs-on: macos-latest/);
  });

  it("signs the manifests with the channel's key in one step of the build job", () => {
    const withKey = steps(build).filter((s) => s.includes("MODUO_NATIVE_KEY"));
    expect(withKey).toHaveLength(1);
    expect(withKey[0]).toMatch(/native-manifest\.ts pack\b/);
    expect(withKey[0]).toContain(
      "inputs.channel == 'production' && secrets.MODUO_NATIVE_KEY_PRODUCTION",
    );
    expect(withKey[0]).toContain("inputs.channel == 'staging' && secrets.MODUO_NATIVE_KEY_STAGING");
    expect(withKey[0]).not.toMatch(
      /MODUO_NATIVE_KEY_PRODUCTION\s*\|\|\s*secrets\.MODUO_NATIVE_KEY_STAGING/,
    );
    expect(withKey[0]).toContain("--target darwin");
  });

  it("no other job or workflow ever sees the native signing keys", () => {
    expect(code(shared).replace(build, "")).not.toContain("MODUO_NATIVE_KEY");
    for (const name of fs.readdirSync(path.join(root, W))) {
      if (name === "_native-release.yml") continue;
      expect({ name, key: code(read(`${W}/${name}`)).includes("MODUO_NATIVE_KEY") }).toEqual({
        name,
        key: false,
      });
    }
  });

  it("never needs jq or Node on the Mac runner (it has neither)", () => {
    expect(build).not.toMatch(/(^|[\s|(])jq\s/m);
    expect(build).not.toMatch(/(^|[\s|(])node\s/m);
    expect(build).not.toMatch(/setup-node/);
  });

  it("uploads symbols only when the PostHog CLI's secrets exist, else a notice", () => {
    expect(needs(symbols)).toContain("build-native");
    expect(symbols).toContain("secrets.HOG_PERSONAL_API_KEY");
    expect(symbols).toContain("vars.HOG_PROJECT_ID");
    expect(symbols).toContain("vars.HOG_HOST");
    expect(symbols).toMatch(/::notice::/);
    expect(symbols).toMatch(/@posthog\/cli@\d+\.\d+\.\d+/);
    expect(symbols).toMatch(/dsym upload/);
    expect(symbols).not.toMatch(/self-hosted/);
  });

  it("publishes from cloudflare-deploy: verify, then upload (pointer last, forward only), then check the live server", () => {
    expect(publish).toMatch(/^ {4}environment: cloudflare-deploy\s*$/m);
    expect(needs(publish)).toEqual(
      expect.arrayContaining(["version", "build-native", "notarize-native"]),
    );
    const c = condition(publish);
    expect(c).toContain("needs.build-native.result == 'success'");
    expect(c).toContain("needs.notarize-native.result == 'skipped'");
    expect(c).toContain("needs.build-native.outputs.signed == 'true'");
    const verify = publish.search(/native-manifest\.ts verify\b/);
    const upload = publish.search(/native-publish\.ts publish\b/);
    const check = publish.search(/native-publish\.ts check\b/);
    expect(verify).toBeGreaterThan(-1);
    expect(upload).toBeGreaterThan(verify);
    expect(check).toBeGreaterThan(upload);
    expect(publish).toContain("CLOUDFLARE_API_TOKEN");
    expect(publish).toMatch(/wrangler@4\.147\.0/);
    expect(publish).not.toContain("MODUO_NATIVE_KEY");
    expect(publish).not.toContain("APPLE_");
  });

  it("only staging for now: production is ND-11", () => {
    expect(version).toMatch(/\[ "\$CHANNEL" = staging \]/);
  });
});

// ND-5 review (validator, 2026-12-11).
describe("_native-release.yml: review guards", () => {
  const symbols = job(shared, "symbols");
  const publish = job(shared, "publish");
  const build = job(shared, "build-native");

  it("uploads symbols from a GitHub Mac (posthog-cli needs Xcode's dwarfdump) and fails when none went", () => {
    expect(symbols).toMatch(/runs-on: macos-latest/);
    expect(symbols).toMatch(/Failed to process dSYM/);
  });

  it("keeps the symbols even when Apple rejects the build", () => {
    const upload = build.search(/name: native-symbols/);
    const submit = build.search(/ci-macos-notarize\.sh submit/);
    expect(upload).toBeGreaterThan(-1);
    expect(upload).toBeLessThan(submit);
  });

  it("checks a 204 against the channel's settings from KV", () => {
    const read = publish.search(/kv key get[^\n]*"\$KEY"/);
    const check = publish.search(/native-publish\.ts check\b/);
    expect(read).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(read);
    expect(publish).toMatch(/--channel-config/);
  });

  it("publishes nothing in a cancelled run", () => {
    expect(condition(publish)).toMatch(/^!cancelled\(\)/);
  });

  it("leaves moduo-mac to a Tauri build that may want it; the Tauri pipeline asks nothing of the kind", () => {
    const pick = job(shared, "pick-runner");
    expect(pick).toMatch(/avoid_workflows: [^\n]*desktop-release\.yml/);
    expect(pick).toMatch(/avoid_workflows: [^\n]*\brelease\.yml/);
    expect(job(desktop, "pick-runner")).not.toContain("avoid_workflows");
    expect(code(picker)).toMatch(/for wf in \$AVOID; do/);
  });
});

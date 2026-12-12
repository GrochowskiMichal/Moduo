import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

// Build, CI and agent-tooling traps that used to be gotcha entries (HV-14c, AC30): each one bit
// once, and each check is the line a careless edit would change. Text checks, like
// ai-review.test.ts: the repo has no YAML parser.
const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const exists = (rel: string) => fs.existsSync(path.join(root, rel));
const workflowDir = ".github/workflows";
const workflows = fs
  .readdirSync(path.join(root, workflowDir))
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => ({
    file: `${workflowDir}/${f}`,
    text: read(`${workflowDir}/${f}`),
  }));
// Comments may say anything; the checks are about what runs.
const code = (text: string) =>
  text
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n");

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "target",
  "storybook-static",
]);

function filesUnder(dir: string, match: RegExp): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(root, rel), {
      withFileTypes: true,
    })) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (match.test(entry.name)) out.push(child);
    }
  };
  if (exists(dir)) walk(dir);
  return out;
}

/** The steps of a workflow, each from its `- name:`/`- uses:` line to the next step. */
function steps(text: string): string[] {
  return text.split(/\n(?=\s+- (?:name|uses|id):)/);
}

describe("workflows", () => {
  it("pins one Supabase CLI version, on the major stack.sh asks for", () => {
    // CLI 3 changed where an unmarked db command goes (the local stack, not the linked
    // project) and what the prod snapshot needs (--remote, --read-only), so CI's CLI and
    // the scripts move together.
    const pins = workflows.flatMap(({ file, text }) =>
      steps(text)
        .filter((step) => /uses:\s*supabase\/setup-cli@/.test(step))
        .map((step) => ({
          file,
          version: step.match(/^\s+version:\s*(\S+)/m)?.[1],
        })),
    );
    expect(pins.length).toBeGreaterThan(0);
    expect([...new Set(pins.map((pin) => pin.version))]).toHaveLength(1);
    const minimum = read("scripts/local/stack.sh").match(/>= (\d+) \)\)/)?.[1];
    expect(minimum).toBeDefined();
    expect(pins[0]?.version?.split(".")[0]).toBe(minimum);
  });

  it("never hides a failing command behind export", () => {
    // `export X="$(cmd)"` returns 0 when cmd fails: assign first, then export.
    const shells = [
      ...workflows,
      ...[
        ...filesUnder("scripts", /\.sh$/),
        ...filesUnder("infra", /\.sh$/),
        ...filesUnder(".claude/hooks", /\.sh$/),
      ].map((file) => ({
        file,
        text: read(file),
      })),
    ];
    const hits = shells.flatMap(({ file, text }) =>
      code(text)
        .split("\n")
        .filter((l) => /\bexport\s+\w+=\S*\$\(/.test(l))
        .map((l) => `${file}: ${l.trim()}`),
    );
    expect(hits).toEqual([]);
  });

  it("uses $GITHUB_WORKSPACE, not the expression, in scripts", () => {
    // On Windows `shell: bash`, `${{ github.workspace }}` loses its backslashes (D:aModuoModuo).
    const hits = workflows.filter(({ text }) =>
      /\$\{\{\s*github\.workspace\s*\}\}/.test(code(text)),
    );
    expect(hits.map((w) => w.file)).toEqual([]);
  });

  it("calls reusable workflows with secrets: inherit", () => {
    // An explicit `secrets:` list leaves environment secrets empty in the called jobs (2026-10-19:
    // every signed build got an empty TAURI_SIGNING_PRIVATE_KEY).
    const calls = workflows.flatMap(({ file, text }) =>
      code(text)
        .split(/\n(?=  [\w-]+:\n)/)
        .filter((job) => /uses: \.\/\.github\/workflows\//.test(job))
        .map((job) => ({ file, job })),
    );
    expect(calls.length).toBeGreaterThan(0);
    for (const { file, job } of calls) {
      expect({ file, inherit: /\n\s+secrets: inherit\b/.test(job) }).toEqual({
        file,
        inherit: true,
      });
    }
    const declared = workflows.filter(({ text }) =>
      /workflow_call:[\s\S]*?\n {4}secrets:/.test(
        code(text).split("\njobs:")[0] ?? "",
      ),
    );
    expect(declared.map((w) => w.file)).toEqual([]);
  });

  it("grants actions: write to every call of the Mac-runner picker", () => {
    // GitHub validates every nested job of a called workflow, even one its inputs skip:
    // _pick-mac-runner.yml's mac-watchdog asks for actions: write, so a call that doesn't grant
    // it fails the whole run at startup (startup_failure, no jobs).
    const calls = workflows.flatMap(({ file, text }) =>
      code(text)
        .split(/\n(?=  [\w-]+:\n)/)
        .filter((job) =>
          /uses:\s*\.\/\.github\/workflows\/_pick-mac-runner\.yml/.test(job),
        )
        .map((job) => ({
          file,
          job: job.split("\n")[0],
          grants: /\n {6}actions:\s*write/.test(job),
        })),
    );
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter((c) => !c.grants)).toEqual([]);
  });

  it("pins third-party actions to commit SHAs", () => {
    // They run next to the signing keys and deploy tokens: a moved tag would run new code there
    // (ci-release.md). actions/* and local workflows are exempt.
    const loose = workflows.flatMap(({ file, text }) =>
      code(text)
        .split("\n")
        .map((l) => /^\s*(?:-\s+)?uses:\s*([^\s#]+)/.exec(l)?.[1])
        .filter(
          (u): u is string =>
            !!u && !u.startsWith("./") && !u.startsWith("actions/"),
        )
        .filter((u) => !/@[0-9a-f]{40}$/.test(u))
        .map((u) => `${file}: ${u}`),
    );
    expect(loose).toEqual([]);
  });

  it("keeps the Rust cache when a Mac build fails", () => {
    // Without cache-on-failure every failed signing run compiled cold the next time.
    for (const file of ["_desktop-release.yml", "_native-release.yml"]) {
      const caches = steps(code(read(`${workflowDir}/${file}`))).filter((s) =>
        s.includes("Swatinem/rust-cache@"),
      );
      expect({ file, caches: caches.length > 0 }).toEqual({
        file,
        caches: true,
      });
      for (const step of caches) expect(step).toMatch(/cache-on-failure: true/);
    }
  });

  it("keeps the Rust cache when a desktop build fails", () => {
    // Without cache-on-failure every failed signing run left Windows compiling cold (~17 min).
    const release = read(`${workflowDir}/_desktop-release.yml`);
    const caches = steps(code(release)).filter((s) =>
      s.includes("Swatinem/rust-cache@"),
    );
    expect(caches.length).toBeGreaterThan(0);
    for (const step of caches) expect(step).toMatch(/cache-on-failure: true/);
  });

  it("never hands Apple credentials to tauri build", () => {
    // APPLE_ID/APPLE_PASSWORD turn Tauri's own .app notarization back on, and APPLE_CERTIFICATE
    // imports a second cert (codesign hung 1.5 h). The workflow imports and notarizes itself.
    const release = read(`${workflowDir}/_desktop-release.yml`);
    const builds = steps(code(release)).filter((s) => /tauri build/.test(s));
    expect(builds.length).toBeGreaterThan(0);
    for (const step of builds) {
      expect(step).not.toMatch(/\bAPPLE_(ID|PASSWORD|CERTIFICATE)\s*:/);
    }
  });

  it("runs the native app's gate when apps/native changes", () => {
    // `bun run verify` covers no Rust: without this job a broken apps/native lands green
    // (specs/native-foundation.md, NF-2).
    const checks = code(read(`${workflowDir}/checks.yml`));
    const jobs = checks.split(/\n(?=  [\w-]+:\n)/);
    const job = (name: string) =>
      jobs.find(
        (j) => j.startsWith(`\n  ${name}:\n`) || j.startsWith(`  ${name}:\n`),
      ) ?? "";

    const paths = job("oracle-paths");
    expect(paths).toMatch(/native: \$\{\{ steps\.paths\.outputs\.native \}\}/);
    expect(paths).toMatch(/apps\/native\/\*[^)]*\) native=true/);

    const native = job("native-check");
    expect(native).toMatch(
      /if: needs\.oracle-paths\.outputs\.native == 'true'/,
    );
    // GitHub's Mac, never the self-hosted one: this runs on any push (ci-release.md).
    expect(native).toMatch(/runs-on: macos-latest/);
    expect(native).not.toMatch(/self-hosted/);
    expect(native).toMatch(/working-directory: apps\/native/);
    expect(native).toMatch(/rust-toolchain\.toml/);
    for (const command of [
      "cargo fmt --all --check",
      "cargo clippy --locked --all-targets -- -D warnings",
      "cargo test --locked",
    ]) {
      expect(native).toContain(command);
    }

    const gate = job("static-checks");
    expect(gate).toMatch(/needs: \[[^\]]*\bnative-check\b/);
    expect(gate).toMatch(
      /native-check \$\{\{ needs\.oracle-paths\.outputs\.native \}\} \$\{\{ needs\.native-check\.result \}\}/,
    );
  });

  it("keeps native:check and the CI job running the same commands", () => {
    const script = JSON.parse(read("package.json")).scripts[
      "native:check"
    ] as string;
    const native =
      code(read(`${workflowDir}/checks.yml`))
        .split(/\n(?=  [\w-]+:\n)/)
        .find((j) => j.startsWith("  native-check:\n")) ?? "";
    for (const command of script
      .split("&&")
      .map((c) => c.trim())
      .filter((c) => c.startsWith("cargo"))) {
      expect(native).toContain(command);
    }
  });
});

describe("Workers", () => {
  it("export only handlers from their entry module", () => {
    // wrangler refuses a main module that exports a constant ("not of type 'function or
    // ExportedHandler'") though tsc and the tests pass. Logic and constants go in another module.
    const entries = Bun.spawnSync(["git", ...["ls-files", "*wrangler.jsonc"]], {
      cwd: root,
    })
      .stdout.toString()
      .split("\n")
      .filter(Boolean)
      .map((config) => {
        const main = /"main":\s*"([^"]+)"/.exec(read(config))?.[1];
        return main ? path.posix.join(path.posix.dirname(config), main) : "";
      })
      .filter(Boolean);
    expect(entries.length).toBeGreaterThan(4);
    for (const file of entries) {
      const exported =
        read(file).match(/^export\s+(?:const|let|var|class|enum)\s+\w+/gm) ??
        [];
      expect({ file, exported }).toEqual({ file, exported: [] });
    }
  });
});

describe("workspaces", () => {
  it("lets a sparse suite pass an empty CI shard", () => {
    // CI runs every suite as --shard N/3, and rstest fails a shard that gets no files.
    const configs = Bun.spawnSync(
      ["git", ...["ls-files", "*rstest.config.ts"]],
      { cwd: root },
    )
      .stdout.toString()
      .split("\n")
      .filter(Boolean);
    expect(configs.length).toBeGreaterThan(0);
    // scripts/ runs on `bun test` (no config file); it needs the same flag on the command line.
    expect(JSON.parse(read("package.json")).scripts["test:scripts"]).toContain(
      "--pass-with-no-tests",
    );
    for (const config of configs) {
      const dir = path.dirname(config);
      const tests = filesUnder(dir, /\.test\.tsx?$/).length;
      if (tests >= 3) continue;
      expect({
        config,
        passWithNoTests: /passWithNoTests:\s*true/.test(read(config)),
      }).toEqual({
        config,
        passWithNoTests: true,
      });
    }
  });

  it("keeps Bun's flat node_modules and turbo out of AGENTS.md", () => {
    // Workspaces switch Bun to its isolated linker (bundle changes, phantom deps break), and
    // turbo writes its own guidance block into AGENTS.md when it detects an agent.
    expect(read("bunfig.toml")).toMatch(/^linker = "hoisted"$/m);
    expect(JSON.parse(read("turbo.json"))).toMatchObject({
      agentGuidance: false,
    });
  });

  it("rebuilds the app when only the release notes change", () => {
    // release-notes/ is outside the app's workspace; without the input a cached build ships old notes.
    const tasks = JSON.parse(read("apps/app/turbo.json")).tasks as Record<
      string,
      { inputs?: string[] }
    >;
    for (const task of ["build", "typecheck", "test"]) {
      expect(tasks[task]?.inputs ?? []).toContain(
        "$TURBO_ROOT$/release-notes/**",
      );
    }
  });

  // .bun-version pins Bun for CI (setup-bun's bun-version-file) and the Mac runner; package.json's
  // packageManager pins it locally. Bumping one alone would run two Bun versions.
  it("pins the same Bun in .bun-version and package.json", () => {
    const pinned = read(".bun-version").trim();
    const pm = (JSON.parse(read("package.json")) as { packageManager?: string })
      .packageManager;
    expect(pm).toBe(`bun@${pinned}`);
  });

  it("keeps typescript installed", () => {
    // It supplies tsc for every typecheck script and `tsc --lsp` for the ts7-lsp plugin.
    expect(JSON.parse(read("package.json")).devDependencies).toHaveProperty(
      "typescript",
    );
  });
});

describe("desktop bundle", () => {
  it("builds the frontend for the desktop target into frontendDist", () => {
    // A web-target build puts index.html in dist/web/ and stubs @tauri-apps/api/core, so the
    // bundle shows "asset not found: index.html". A stale dist/ hides it locally.
    const conf = JSON.parse(read("apps/desktop/src-tauri/tauri.conf.json"))
      .build as {
      beforeBuildCommand: string;
      frontendDist: string;
    };
    const script = /(\S+)$/.exec(conf.beforeBuildCommand)?.[1] ?? "";
    expect(JSON.parse(read("apps/app/package.json")).scripts[script]).toMatch(
      /MODUO_TARGET=desktop/,
    );
    expect(
      path.normalize(path.join("apps/desktop/src-tauri", conf.frontendDist)),
    ).toBe(path.normalize("apps/app/dist"));
  });

  it("keeps the Liquid Glass app icon source", () => {
    // Lost in merges twice; `bun run icon:liquid` regenerates the icons from it.
    expect(exists("scripts/icons/source/Moduo.icon")).toBe(true);
  });
});

describe("project skills", () => {
  const skills = fs
    .readdirSync(path.join(root, ".claude/skills"), { withFileTypes: true })
    .filter((e) => !e.name.startsWith("."));

  it("never link outside the repo", () => {
    // `npx skills add` symlinks into .claude/skills/ from a local .agents/ folder; committed,
    // every other clone gets dead links. A link to a committed plugin skill is fine.
    const tracked = new Set(
      Bun.spawnSync(["git", ...["ls-files", "tools/claude-plugins"]], {
        cwd: root,
      })
        .stdout.toString()
        .split("\n")
        .map((f) => path.dirname(f)),
    );
    const dangling = skills
      .filter((e) => e.isSymbolicLink())
      .map((e) => `.claude/skills/${e.name}`)
      .filter((link) => {
        const target = path.relative(
          root,
          path.resolve(
            root,
            path.dirname(link),
            fs.readlinkSync(path.join(root, link)),
          ),
        );
        return ![...tracked].some(
          (dir) => dir === target || dir.startsWith(`${target}/`),
        );
      });
    expect(dangling).toEqual([]);
  });

  it("say when to use them inside the listing's 300-character cap", () => {
    // .claude/settings.json caps each description at skillListingMaxDescChars in the listing a
    // session carries, so a trigger clause past the cap is never seen. Third-party copies (they
    // carry a LICENSE) keep their upstream text.
    const cap = JSON.parse(read(".claude/settings.json"))
      .skillListingMaxDescChars as number;
    expect(cap).toBe(300);
    const blind = skills
      .map((e) => e.name)
      .filter((n) => !exists(`.claude/skills/${n}/LICENSE`))
      .filter((n) => {
        const desc =
          /^description: (.*)$/m.exec(
            read(`.claude/skills/${n}/SKILL.md`),
          )?.[1] ?? "";
        return !/\b(use|read it) (when|after|before|for|at|it)\b/i.test(
          desc.slice(0, cap),
        );
      });
    expect(blind).toEqual([]);
  });

  it("never take a built-in command's name", () => {
    // A built-in slash command wins over a same-named skill, so `/plan` never reached ours.
    const reserved = new Set([
      "plan",
      "review",
      // Claude Code's own /ship (commit, push, open a PR) took the release skill's name on 2026-11-26.
      "ship",
      "steward",
      "simplify",
      "verify",
      "loop",
      "run",
      "init",
      "compact",
      "ultraplan",
      "ultrareview",
      "help",
      "clear",
      "config",
      "doctor",
      "model",
      "goal",
    ]);
    expect(skills.map((e) => e.name).filter((n) => reserved.has(n))).toEqual(
      [],
    );
  });
});

describe("Bun process APIs", () => {
  it("keeps node:child_process out of Bun-run tooling", () => {
    // Bun scripts use Bun.spawnSync, Bun.spawn or Bun.$. Only Node-run files may import it:
    // Playwright specs (e2e/) and plain Node .mjs scripts.
    const nodeRun = new Set(["apps/site/scripts/typeface-data.mjs"]);
    const res = Bun.spawnSync(
      [
        "git",
        "grep",
        "-l",
        "-E",
        "child_process",
        "--",
        "scripts",
        "tools",
        "apps/*/scripts",
      ],
      { cwd: root },
    );
    const offenders = res.stdout
      .toString()
      .split("\n")
      .filter(
        (f) =>
          /\.(m?[jt]s)$/.test(f) &&
          !nodeRun.has(f) &&
          f !== "scripts/ci/config-traps.test.ts",
      );
    expect(offenders).toEqual([]);
  });
});

import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Runs every hook's own shell tests (.claude/hooks/*.test.sh) in verify (HV-1: AC1, AC6, AC7, AC9).
// Each script prints "<hook>: all passed" and exits 0 only when every case holds.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const HOOKS = path.join(ROOT, ".claude/hooks");
const scripts = readdirSync(HOOKS)
  .filter((f) => f.endsWith(".test.sh"))
  .sort();

// A session's own switches must not leak into the cases that check their absence.
const env = { ...process.env };
for (const key of [
  "MODUO_SUPABASE_NO_PROMPT",
  "MODUO_LANE",
  "MODUO_LANE_SANDBOX",
  "MODUO_ALLOW_BYPASS",
  "GUARD_GIT_CLAUDE_CWDS",
  "MODUO_SESSION_ID",
  "CLAUDE_ENV_FILE",
]) {
  delete env[key];
}

describe(".claude/hooks", () => {
  it("has a shell test for every guard and the session hooks", () => {
    for (const hook of [
      "guard-git",
      "guard-release",
      "guard-prod-db",
      "guard-mcp-writes",
      "guard-glob",
      "guard-lane",
      "session-start",
      "session-title",
    ]) {
      expect(scripts).toContain(`${hook}.test.sh`);
    }
  });

  it.each(scripts)("%s passes", (script) => {
    const run = Bun.spawnSync(["bash", path.join(HOOKS, script)], { env });
    const name = script.replace(/\.test\.sh$/, "");
    expect(run.stdout.toString() + run.stderr.toString()).toContain(`${name}: all passed`);
    expect(run.exitCode).toBe(0);
  });
});

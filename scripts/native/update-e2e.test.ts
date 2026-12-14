import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { appPids, parseArgs, TEST_KEY_ID, waitFor } from "./update-e2e";

const root = join(import.meta.dir, "../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

// ND-10 (specs/native-distribution.md AC11): the nightly update loop on a real Mac.
describe("native update e2e", () => {
  it("finds the app's processes but not the update supervisor", () => {
    const exe = "/tmp/w/Applications/Moduo Native E2E.app/Contents/MacOS/moduo-app";
    const ps = [
      `  101 ${exe}`,
      `  102 ${exe} --apply-update --live /tmp/w/x --dir /tmp/w/y --build 3 --data-dir /d`,
      `  103 ${exe}-other`,
      "  104 /Applications/Moduo Native.app/Contents/MacOS/moduo-app",
      `  105 ${exe} -psn_0_1234`,
      "garbage",
    ].join("\n");
    expect(appPids(ps, exe)).toEqual([101, 105]);
  });

  it("gives up waiting with what it waited for", async () => {
    await expect(waitFor("nothing", 0, () => false)).rejects.toThrow(/waiting for nothing/);
    await waitFor("now", 0, () => true);
  });

  it("takes only --work and --keep", () => {
    expect(parseArgs([])).toEqual({ keep: false });
    expect(parseArgs(["--keep", "--work", "/tmp/x"])).toEqual({ keep: true, work: "/tmp/x" });
    expect(() => parseArgs(["--sign", "x"])).toThrow(/unknown/);
  });

  it("signs with the ND-3 test key, never a channel key", () => {
    const vectors = JSON.parse(read("apps/native/crates/updater/tests/fixtures/vectors.json"));
    expect(TEST_KEY_ID).toBe(vectors.keyId);
    const script = read("scripts/native/update-e2e.ts");
    expect(script).toContain("testPrivateKey()");
    expect(script).not.toMatch(/MODUO_NATIVE_KEY|--sign|--remote/);
  });

  it("runs nightly on GitHub's Mac with no secrets and no environment", () => {
    // The YAML without its comments, which name what the job must never use.
    const wf = read(".github/workflows/native-update-e2e.yml")
      .split("\n")
      .filter((line) => !line.trim().startsWith("#"))
      .join("\n");
    expect(wf).toMatch(/schedule:[\s\S]*?- cron: "[^"]+"/);
    expect(wf).toContain("workflow_dispatch:");
    expect(wf).toMatch(/runs-on: macos-latest/);
    expect(wf).not.toMatch(/self-hosted|moduo-mac|_pick-mac-runner/);
    expect(wf).not.toMatch(/secrets\.|environment:/);
    expect(wf).toMatch(/permissions:\s*\n\s*contents: read/);
    expect(wf).toContain("bun scripts/native/update-e2e.ts");
    expect(wf).toContain("--features e2e --test e2e_feature");
  });
});

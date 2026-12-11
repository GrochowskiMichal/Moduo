import { describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { infoPlist, signBundle } from "./bundle";

// ND-1 (AC1), macOS only: the bundler signs with the hardened runtime. A shell-script app stands
// in for the real binary, so this needs no release build.
describe.skipIf(process.platform !== "darwin")("native bundle signing", () => {
  it("signs with hardened runtime", () => {
    const dir = mkdtempSync(join(tmpdir(), "native-bundle-"));
    const app = join(dir, "Moduo Native.app");
    mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
    writeFileSync(join(app, "Contents/Info.plist"), infoPlist({ version: "1.0.0", build: 1 }));
    const exe = join(app, "Contents/MacOS/moduo-app");
    writeFileSync(exe, "#!/bin/sh\nexit 0\n");
    chmodSync(exe, 0o755);
    signBundle(app, "-");
    const verify = Bun.spawnSync(["codesign", "--verify", "--strict", app]);
    expect(verify.exitCode).toBe(0);
    const info = Bun.spawnSync(["codesign", "-dv", app]).stderr.toString();
    expect(info).toMatch(/flags=0x[0-9a-f]+\([^)]*runtime/);
    expect(info).toContain("Identifier=com.moduo.native");
  });
});

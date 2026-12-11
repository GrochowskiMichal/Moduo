import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { APP, infoPlist, parseArgs, requireBackend } from "./bundle";

const root = join(import.meta.dir, "../..");

// ND-1 (specs/native-distribution.md AC1, AC2): the release bundle of the native app.
describe("native bundle", () => {
  it("writes Info.plist with version, build and identity", () => {
    const plist = infoPlist({ version: "2026.1211.0-rc.12", build: 1765460000 });
    const key = (k: string) =>
      new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1];
    expect(key("CFBundleIdentifier")).toBe("com.moduo.native");
    expect(key("CFBundleName")).toBe("Moduo Native");
    expect(key("CFBundleDisplayName")).toBe("Moduo Native");
    expect(key("CFBundleExecutable")).toBe("moduo-app");
    expect(key("CFBundleShortVersionString")).toBe("2026.1211.0-rc.12");
    expect(key("CFBundleVersion")).toBe("1765460000");
    expect(key("CFBundlePackageType")).toBe("APPL");
    expect(key("LSMinimumSystemVersion")).toBe("14.0");
    expect(key("CFBundleIconFile")).toBe("icon");
    expect(key("CFBundleIconName")).toBe("Moduo");
    expect(plist).toMatch(/<key>NSHighResolutionCapable<\/key>\s*<true\/>/);
  });

  it("escapes what it writes into the plist", () => {
    expect(infoPlist({ version: "1<2&3", build: 1 })).toContain("1&lt;2&amp;3");
  });

  it("names the bundle as the Rust release identity does", () => {
    const identity = readFileSync(join(root, "apps/native/crates/config/src/identity.rs"), "utf8");
    const release = /pub const RELEASE: Identity = Identity \{([^}]*)\}/.exec(identity)![1]!;
    expect(release).toContain(`bundle_id: "${APP.id}"`);
    expect(release).toContain(`product_name: "${APP.name}"`);
  });

  it("refuses a release build without the Supabase values", () => {
    expect(() => requireBackend({})).toThrow(/PUBLIC_SUPABASE_URL/);
    expect(() => requireBackend({ PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).toThrow(
      /PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
    expect(
      requireBackend({
        PUBLIC_SUPABASE_URL: "https://x.supabase.co",
        PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k",
      }),
    ).toEqual({ url: "https://x.supabase.co", key: "k" });
  });

  it("stops before cargo when run without them", () => {
    const run = Bun.spawnSync(["bun", join(import.meta.dir, "bundle.ts")], {
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" },
    });
    expect(run.exitCode).toBe(2);
    expect(run.stderr.toString()).toContain("PUBLIC_SUPABASE_URL");
    expect(run.stdout.toString()).not.toContain("cargo build");
  });

  it("reads its flags", () => {
    expect(parseArgs([])).toMatchObject({
      archs: [process.arch === "arm64" ? "aarch64" : "x86_64"],
      sign: "-",
    });
    expect(parseArgs(["--universal", "--sign", "Developer ID Application: X (T)"])).toMatchObject({
      archs: ["aarch64", "x86_64"],
      sign: "Developer ID Application: X (T)",
    });
    expect(() => parseArgs(["--nope"])).toThrow(/--nope/);
  });
});

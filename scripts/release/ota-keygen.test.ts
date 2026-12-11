// Contract tests for SF-4: ota-keygen writes per-channel ed25519 keys to files for a person to
// upload (MODUO_OTA_KEY_STAGING / MODUO_OTA_KEY_PRODUCTION in `desktop-signing`) and never prints
// a private key.

import { describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { generateKeys, generateOtaKeys } from "./ota-keygen";
import { keyIdOf } from "./native-manifest";
import { canonicalManifest, manifestFor, signManifest, verifyManifest } from "./ota-manifest";

const REPO = path.resolve(import.meta.dirname, "../..");

function capture() {
  const lines: string[] = [];
  return { lines, log: (line: string) => lines.push(line) };
}

describe("ota-keygen", () => {
  it("writes one private key file per channel, owner-only, and prints only public halves", () => {
    const out = mkdtempSync(path.join(tmpdir(), "ota-keys-"));
    const { lines, log } = capture();
    const keys = generateOtaKeys({ out, log });

    for (const channel of ["staging", "production"] as const) {
      const file = path.join(out, `MODUO_OTA_KEY_${channel.toUpperCase()}.pem`);
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).mode & 0o777).toBe(0o600);
      const pem = readFileSync(file, "utf8");
      expect(pem).toContain("PRIVATE KEY");
      // The key on disk signs what the printed public key verifies.
      const text = canonicalManifest(
        manifestFor({
          channel,
          build: 1,
          version: "1.0.0",
          gitSha: "x",
          minNativeApi: 1,
          zip: new Uint8Array([1]),
        }),
      );
      expect(verifyManifest(text, signManifest(text, pem), keys[channel])).toBe(true);
      // Nothing printed contains the private key, in PEM or base64.
      const printed = lines.join("\n");
      const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
      expect(printed).not.toContain(body);
      expect(printed).not.toContain(body.slice(0, 24));
      expect(printed).not.toContain("PRIVATE KEY");
    }
    expect(keys.staging).not.toEqual(keys.production);
    // It tells the person what to upload and where the public keys go.
    const printed = lines.join("\n");
    expect(printed).toContain("MODUO_OTA_KEY_STAGING");
    expect(printed).toContain("MODUO_OTA_KEY_PRODUCTION");
    expect(printed).toContain("desktop-signing");
    expect(printed).toContain("keys.rs");
  });

  it("refuses to write inside the repository", () => {
    expect(() =>
      generateOtaKeys({ out: path.join(REPO, "docs/local/ota"), log: () => {} }),
    ).toThrow();
  });

  it("never overwrites an existing key", () => {
    const out = mkdtempSync(path.join(tmpdir(), "ota-keys-"));
    generateOtaKeys({ out, log: () => {} });
    const before = readFileSync(path.join(out, "MODUO_OTA_KEY_STAGING.pem"), "utf8");
    expect(() => generateOtaKeys({ out, log: () => {} })).toThrow();
    expect(readFileSync(path.join(out, "MODUO_OTA_KEY_STAGING.pem"), "utf8")).toBe(before);
  });

  it("--product native writes MODUO_NATIVE_KEY_* and prints keys.rs lines with key ids", () => {
    const out = mkdtempSync(path.join(tmpdir(), "native-keys-"));
    const { lines, log } = capture();
    const keys = generateKeys({ product: "native", out, log });
    const printed = lines.join("\n");
    for (const channel of ["staging", "production"] as const) {
      const file = path.join(out, `MODUO_NATIVE_KEY_${channel.toUpperCase()}.pem`);
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(existsSync(path.join(out, `MODUO_OTA_KEY_${channel.toUpperCase()}.pem`))).toBe(false);
      const pem = readFileSync(file, "utf8");
      const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
      expect(printed).not.toContain(body.slice(0, 24));
      // The keys.rs tuple: (key id, public key bytes).
      const id = keyIdOf(keys[channel]);
      expect(printed).toContain(`("${id}", [${Array.from(keys[channel]).join(", ")}]),`);
      expect(printed).toContain(`MODUO_NATIVE_KEY_${channel.toUpperCase()} --env desktop-signing`);
    }
    expect(printed).not.toContain("PRIVATE KEY");
    expect(printed).toContain("apps/native/crates/updater/src/keys.rs");
    expect(printed).not.toContain("MODUO_OTA_KEY");
  });
});

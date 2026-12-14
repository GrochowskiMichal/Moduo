// Contract tests for SF-4 (specs/ship-fast.md): the signed OTA bundle manifest. The desktop
// shell (apps/desktop/src-tauri/src/bundle/{manifest,keys}.rs) parses it with serde and verifies
// manifest.sig (standard base64 of a 64-byte ed25519 signature) over manifest.json's exact bytes.

import { describe, expect, it } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  builtinManifest,
  canonicalManifest,
  manifestFor,
  pack,
  parseManifest,
  publicKeyOf,
  shellPublicKey,
  signManifest,
  verifyBundle,
  verifyManifest,
} from "./ota-manifest";

function keyPair() {
  const { privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return { pem, publicKey: publicKeyOf(pem) };
}

const ZIP = new TextEncoder().encode("PK\u0003\u0004 not really a zip");

const base = {
  channel: "staging" as const,
  build: 1_764_500_000,
  version: "1.4.0-rc",
  gitSha: "abc1234",
  minNativeApi: 1,
};

describe("manifest", () => {
  it("names its kind, schema, channel, build, version, gitSha, minNativeApi, zipSha256 and zipSize", () => {
    const m = manifestFor({ ...base, zip: ZIP });
    expect(m).toEqual({
      kind: "moduo-ota-bundle",
      schema: 1,
      channel: "staging",
      build: 1_764_500_000,
      version: "1.4.0-rc",
      gitSha: "abc1234",
      minNativeApi: 1,
      zipSha256: new Bun.CryptoHasher("sha256").update(ZIP).digest("hex"),
      zipSize: ZIP.byteLength,
    });
  });

  it("is canonical: fixed key order, no whitespace, the same bytes every time", () => {
    const m = manifestFor({ ...base, zip: ZIP });
    const text = canonicalManifest(m);
    expect(
      text.startsWith('{"kind":"moduo-ota-bundle","schema":1,"channel":"staging","build":'),
    ).toBe(true);
    expect(text).not.toMatch(/\s/);
    // Key order in the input doesn't matter.
    const shuffled = Object.fromEntries(Object.entries(m).reverse()) as typeof m;
    expect(canonicalManifest(shuffled)).toBe(text);
    expect(parseManifest(text)).toEqual(m);
  });

  it("refuses a manifest that isn't one", () => {
    const text = canonicalManifest(manifestFor({ ...base, zip: ZIP }));
    expect(() => parseManifest(text.replace("moduo-ota-bundle", "tauri-update"))).toThrow();
    expect(() => parseManifest(text.replace('"schema":1', '"schema":2'))).toThrow();
    expect(() => parseManifest(text.replace('"channel":"staging"', '"channel":"beta"'))).toThrow();
    expect(() => parseManifest(text.replace(/"build":\d+/, '"build":-1'))).toThrow();
    expect(() => parseManifest("not json")).toThrow();
    expect(() => manifestFor({ ...base, build: 1.5, zip: ZIP })).toThrow();
    expect(() => manifestFor({ ...base, minNativeApi: 0, zip: ZIP })).toThrow();
  });
});

describe("signature", () => {
  it("verifies with the channel key and fails with the other channel's", () => {
    const staging = keyPair();
    const production = keyPair();
    const text = canonicalManifest(manifestFor({ ...base, zip: ZIP }));
    const sig = signManifest(text, staging.pem);

    expect(Buffer.from(sig, "base64")).toHaveLength(64);
    expect(staging.publicKey).toHaveLength(32);
    expect(verifyManifest(text, sig, staging.publicKey)).toBe(true);
    expect(verifyManifest(text, sig, production.publicKey)).toBe(false);
    expect(verifyManifest(text.replace("1.4.0-rc", "6.6.6"), sig, staging.publicKey)).toBe(false);
    expect(verifyManifest(text, "garbage", staging.publicKey)).toBe(false);
  });

  it("accepts the private key as PEM or as the base64 of the PEM (a secret's two shapes)", () => {
    const k = keyPair();
    const text = canonicalManifest(manifestFor({ ...base, zip: ZIP }));
    const asBase64 = Buffer.from(k.pem).toString("base64");
    expect(verifyManifest(text, signManifest(text, asBase64), k.publicKey)).toBe(true);
    expect(publicKeyOf(asBase64)).toEqual(k.publicKey);
  });
});

describe("shell keys", () => {
  const keysRs = (staging: string, production: string) => `
pub fn public_key(channel: Channel) -> Option<[u8; 32]> {
    match channel {
        Channel::Staging => ${staging},
        Channel::Production => ${production},
    }
}`;

  it("reads the public key compiled into the shell, or null while it has none", () => {
    const bytes = Array.from({ length: 32 }, (_, i) => i + 1);
    const rs = keysRs(`Some([${bytes.join(", ")}])`, "None");
    expect(shellPublicKey("staging", rs)).toEqual(Uint8Array.from(bytes));
    expect(shellPublicKey("production", rs)).toBeNull();
  });

  it("the committed keys.rs parses", () => {
    // Either a key or None per channel; never a parse error.
    for (const channel of ["staging", "production"] as const) {
      const key = shellPublicKey(channel);
      expect(key === null || key.length === 32).toBe(true);
    }
  });
});

describe("built-in manifest", () => {
  it("is what the shell's BuiltinManifest reads", () => {
    const text = builtinManifest({
      build: 1_764_400_000,
      version: "1.3.0",
      gitSha: "def5678",
      minNativeApi: 2,
    });
    expect(JSON.parse(text)).toEqual({
      build: 1_764_400_000,
      version: "1.3.0",
      gitSha: "def5678",
      minNativeApi: 2,
    });
    expect(() =>
      builtinManifest({ build: 0, version: "1.3.0", gitSha: "x", minNativeApi: 1 }),
    ).toThrow();
  });
});

describe("pack and verify a bundle directory", () => {
  function dist(build: number) {
    const dir = mkdtempSync(path.join(tmpdir(), "ota-dist-"));
    mkdirSync(path.join(dir, "static/js"), { recursive: true });
    writeFileSync(path.join(dir, "index.html"), "<html></html>");
    writeFileSync(path.join(dir, "static/js/index.1a2b.js"), "console.log(1)");
    writeFileSync(
      path.join(dir, "bundle-manifest.json"),
      builtinManifest({ build, version: "1.4.0-rc", gitSha: "abc1234", minNativeApi: 1 }),
    );
    return dir;
  }

  it("packs bundle.zip, manifest.json and manifest.sig from the built-in manifest", async () => {
    const k = keyPair();
    const out = mkdtempSync(path.join(tmpdir(), "ota-out-"));
    const m = await pack({ dist: dist(1_764_500_000), out, channel: "staging", privateKey: k.pem });
    expect(m.build).toBe(1_764_500_000);
    expect(m.channel).toBe("staging");
    const zip = readFileSync(path.join(out, "bundle.zip"));
    expect(zip.subarray(0, 2).toString()).toBe("PK");
    expect(m.zipSize).toBe(zip.byteLength);
    const text = readFileSync(path.join(out, "manifest.json"), "utf8");
    expect(text).toBe(canonicalManifest(m));
    expect(
      verifyManifest(text, readFileSync(path.join(out, "manifest.sig"), "utf8"), k.publicKey),
    ).toBe(true);

    expect(verifyBundle({ dir: out, channel: "staging", publicKey: k.publicKey })).toEqual([]);
    // The other channel's key, the other channel's name, a changed zip: each one refused.
    expect(
      verifyBundle({ dir: out, channel: "staging", publicKey: keyPair().publicKey }),
    ).not.toEqual([]);
    expect(verifyBundle({ dir: out, channel: "production", publicKey: k.publicKey })).not.toEqual(
      [],
    );
    writeFileSync(path.join(out, "bundle.zip"), Buffer.concat([zip, Buffer.from("x")]));
    expect(verifyBundle({ dir: out, channel: "staging", publicKey: k.publicKey })).not.toEqual([]);
  });

  it("refuses a dist without a built-in manifest (never a web build)", async () => {
    const k = keyPair();
    const bare = mkdtempSync(path.join(tmpdir(), "ota-dist-"));
    writeFileSync(path.join(bare, "index.html"), "<html></html>");
    const out = mkdtempSync(path.join(tmpdir(), "ota-out-"));
    await expect(
      pack({ dist: bare, out, channel: "staging", privateKey: k.pem }),
    ).rejects.toThrow();
  });
});

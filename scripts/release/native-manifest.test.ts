// Contract tests for ND-3 (specs/native-distribution.md, AC4): the native signer writes the
// canonical manifest the Rust verifier (apps/native/crates/updater) reads, its signature
// round-trips, and the shared vectors file is what the signer makes today.

import { describe, expect, it } from "bun:test";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  canonicalNativeManifest,
  downloadUrl,
  keyIdOf,
  nativeKeysOf,
  nativeManifestFor,
  packNative,
  parseNativeManifest,
  testPrivateKey,
  VECTORS_FILE,
  vectorsJson,
  verifyNativeDir,
} from "./native-manifest";
import { publicKeyOf, signManifest, verifyManifest } from "./ota-manifest";

const BYTES = new TextEncoder().encode("moduo native zip");

function input(keyId: string) {
  return {
    channel: "staging" as const,
    target: "darwin",
    arch: "aarch64",
    build: 1765400000,
    version: "2026.1211.0-rc.7",
    gitSha: "0123abcd",
    file: "Moduo-Native_aarch64.zip",
    bytes: BYTES,
    minOs: "13.0",
    keyId,
  };
}

function freshKey() {
  const pem = generateKeyPairSync("ed25519")
    .privateKey.export({ type: "pkcs8", format: "pem" })
    .toString();
  const publicKey = publicKeyOf(pem);
  return { pem, publicKey, id: keyIdOf(publicKey) };
}

describe("native-manifest", () => {
  it("signs canonical JSON and verifies it", () => {
    const key = freshKey();
    const m = nativeManifestFor(input(key.id));
    const sha = createHash("sha256").update(BYTES).digest("hex");
    const text = canonicalNativeManifest(m);
    // Fixed key order, no whitespace: the bytes the Rust crate re-serialises.
    expect(text).toBe(
      `{"kind":"moduo-native-app","schema":1,"channel":"staging","target":"darwin","arch":"aarch64","build":1765400000,"version":"2026.1211.0-rc.7","gitSha":"0123abcd","file":"Moduo-Native_aarch64.zip","size":16,"sha256":"${sha}","minOs":"13.0","keyId":"${key.id}"}`,
    );
    expect(parseNativeManifest(text)).toEqual(m);
    const sig = signManifest(text, key.pem);
    expect(verifyManifest(text, sig, key.publicKey)).toBe(true);
    expect(verifyManifest(text.replace("rc.7", "rc.8"), sig, key.publicKey)).toBe(false);
    expect(verifyManifest(text, sig, freshKey().publicKey)).toBe(false);
  });

  it("names a key by the first 8 hex of its public key's sha256", () => {
    const key = freshKey();
    const expected = createHash("sha256").update(key.publicKey).digest("hex").slice(0, 8);
    expect(key.id).toBe(expected);
    expect(key.id).toMatch(/^[0-9a-f]{8}$/);
  });

  it("refuses a manifest field the app would refuse", () => {
    const id = freshKey().id;
    const bad = [
      { file: "../Moduo-Native_aarch64.zip" },
      { file: ".hidden" },
      { file: "a/b.zip" },
      { build: 0 },
      { build: 1.5 },
      { channel: "beta" },
      { target: "Darwin" },
      { arch: "" },
      { version: "" },
      { minOs: "" },
      { keyId: "ABCDEF12" },
      { keyId: "abc" },
    ];
    for (const change of bad) {
      expect(() => nativeManifestFor({ ...input(id), ...change } as never)).toThrow();
    }
    const text = canonicalNativeManifest(nativeManifestFor(input(id)));
    expect(() =>
      parseNativeManifest(text.replace("moduo-native-app", "moduo-ota-bundle")),
    ).toThrow();
    expect(() =>
      parseNativeManifest(text.replace(/"sha256":"[0-9a-f]+"/, '"sha256":"ABC"')),
    ).toThrow();
  });

  it("builds the update server's own download URL", () => {
    expect(downloadUrl("https://updates.moduo.app", "staging", 42, "Moduo-Native_x86_64.zip")).toBe(
      "https://updates.moduo.app/download/native/staging/builds/42/Moduo-Native_x86_64.zip",
    );
  });

  it("packs a zip into manifest-<arch>.json and .sig that verify against the key set", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "native-pack-"));
    const file = path.join(dir, "Moduo-Native_aarch64.zip");
    writeFileSync(file, BYTES);
    const key = freshKey();
    const { manifest } = packNative({ ...input(key.id), file, privateKey: key.pem });
    expect(manifest.file).toBe("Moduo-Native_aarch64.zip");
    expect(manifest.size).toBe(BYTES.byteLength);
    const text = readFileSync(path.join(dir, "manifest-aarch64.json"), "utf8");
    expect(text).toBe(canonicalNativeManifest(manifest));
    const sig = readFileSync(path.join(dir, "manifest-aarch64.sig"), "utf8");
    expect(verifyManifest(text, sig, key.publicKey)).toBe(true);

    const keys = [{ id: key.id, publicKey: key.publicKey }];
    expect(verifyNativeDir({ dir, channel: "staging", keys })).toEqual([]);
    // Another channel's set, an empty set, a changed zip: refused.
    expect(verifyNativeDir({ dir, channel: "production", keys }).length).toBeGreaterThan(0);
    expect(verifyNativeDir({ dir, channel: "staging", keys: [freshKey()] }).length).toBeGreaterThan(
      0,
    );
    writeFileSync(file, new TextEncoder().encode("moduo native zap"));
    expect(verifyNativeDir({ dir, channel: "staging", keys }).length).toBeGreaterThan(0);
  });

  it("refuses to pack with a key whose id isn't --key-id", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "native-pack-"));
    const file = path.join(dir, "Moduo-Native_aarch64.zip");
    writeFileSync(file, BYTES);
    expect(() =>
      packNative({ ...input(freshKey().id), file, privateKey: freshKey().pem }),
    ).toThrow();
  });

  it("reads the key sets from keys.rs, ignoring comments", () => {
    const a = freshKey();
    const b = freshKey();
    const line = (k: typeof a) => `    ("${k.id}", [${Array.from(k.publicKey).join(", ")}]),`;
    const rs = [
      "const STAGING: &[TrustedKey] = &[",
      `    // ("${b.id}", [${Array.from(b.publicKey).join(", ")}]),`,
      line(a),
      "];",
      "const PRODUCTION: &[TrustedKey] = &[",
      line(a),
      line(b),
      "];",
    ].join("\n");
    expect(nativeKeysOf("staging", rs)).toEqual([{ id: a.id, publicKey: a.publicKey }]);
    expect(nativeKeysOf("production", rs)).toEqual([
      { id: a.id, publicKey: a.publicKey },
      { id: b.id, publicKey: b.publicKey },
    ]);
    // A line whose id isn't its key's is refused.
    const lying = rs.replace(line(b), `    ("${a.id}", [${Array.from(b.publicKey).join(", ")}]),`);
    expect(() => nativeKeysOf("production", lying)).toThrow();
    // The committed keys.rs parses.
    expect(Array.isArray(nativeKeysOf("staging"))).toBe(true);
    expect(Array.isArray(nativeKeysOf("production"))).toBe(true);
  });

  it("keeps the committed vectors file current", () => {
    expect(readFileSync(VECTORS_FILE, "utf8")).toBe(vectorsJson());
    const vectors = JSON.parse(vectorsJson()) as {
      keyId: string;
      publicKey: number[];
      cases: { manifest: string; signature: string; verifies: boolean }[];
    };
    const publicKey = Uint8Array.from(vectors.publicKey);
    expect(publicKey).toEqual(publicKeyOf(testPrivateKey()));
    expect(vectors.keyId).toBe(keyIdOf(publicKey));
    for (const c of vectors.cases) {
      expect(verifyManifest(c.manifest, c.signature, publicKey)).toBe(c.verifies);
    }
  });

  it("reads keys.rs as rustfmt lays it out", () => {
    const a = freshKey();
    const rs = [
      "const STAGING: &[TrustedKey] = &[(",
      `    "${a.id}",`,
      "    [",
      `        ${Array.from(a.publicKey).join(", ")},`,
      "    ],",
      ")];",
      "const PRODUCTION: &[TrustedKey] = &[];",
    ].join("\n");
    expect(nativeKeysOf("staging", rs)).toEqual([{ id: a.id, publicKey: a.publicKey }]);
    expect(nativeKeysOf("production", rs)).toEqual([]);
  });

  it("refuses version, gitSha and minOs the Rust side would refuse", () => {
    const id = freshKey().id;
    for (const change of [
      { version: "2026 1211" },
      { version: '2026"1211' },
      { version: "2026.1211.0-ü" },
      { gitSha: "abc" },
      { gitSha: "0123ABCD" },
      { minOs: "13.0-beta" },
    ]) {
      expect(() => nativeManifestFor({ ...input(id), ...change })).toThrow();
    }
  });

  it("flags a manifest whose file name names another arch", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "native-pack-"));
    const file = path.join(dir, "Moduo-Native_aarch64.zip");
    writeFileSync(file, BYTES);
    const key = freshKey();
    const { manifestPath, sigPath } = packNative({ ...input(key.id), file, privateKey: key.pem });
    renameSync(manifestPath, path.join(dir, "manifest-x86_64.json"));
    renameSync(sigPath, path.join(dir, "manifest-x86_64.sig"));
    const keys = [{ id: key.id, publicKey: key.publicKey }];
    expect(verifyNativeDir({ dir, channel: "staging", keys })).toEqual([
      "manifest-x86_64.json: names arch aarch64",
    ]);
  });
});

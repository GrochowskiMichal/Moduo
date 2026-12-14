#!/usr/bin/env bun
// Signed manifests for Moduo Native updates (specs/native-distribution.md, ND-3). The app's
// updater (apps/native/crates/updater) reads what this writes, byte for byte:
//
//   manifest-<arch>.json  {kind, schema, channel, target, arch, build, version, gitSha, file,
//                         size, sha256, minOs, keyId}, in that key order, no whitespace
//                         (updater/src/manifest.rs Manifest)
//   manifest-<arch>.sig   standard base64 of the 64-byte ed25519 signature over
//                         manifest-<arch>.json's exact bytes (updater/src/keys.rs verify)
//
// Each channel trusts a key set compiled into the app (updater/src/keys.rs); a manifest names
// the key that signed it by its id, the first 8 hex of the sha256 of its public key. The
// private halves are MODUO_NATIVE_KEY_STAGING / _PRODUCTION in the `desktop-signing`
// environment (`bun scripts/release/ota-keygen.ts --product native`), never the OTA keys.
//
//   bun scripts/release/native-manifest.ts pack --file <zip> --channel <c> --target <t>
//       --arch <a> --build <n> --version <v> --git-sha <sha> --min-os <v> --key-id <id>
//       [--out <dir>]
//       writes and signs <out>/manifest-<arch>.{json,sig} (out: the zip's folder) with
//       MODUO_NATIVE_KEY (PEM, or base64 of the PEM), whose id must be --key-id
//   bun scripts/release/native-manifest.ts verify --dir <dir> --channel <c>
//       checks every manifest-<arch>.json there against keys.rs's set, as the app will
//   bun scripts/release/native-manifest.ts vectors [--write]
//       prints (or writes) the shared test vectors the Rust crate checks, signed with the
//       throwaway test key in updater/tests/fixtures/test-key.txt
//
// Exit 0: done. 1: failed. 2: usage. 3 (verify): keys.rs has no key for the channel yet, so
// no app would accept the build.
import { createHash, createPrivateKey } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { type Channel, CHANNELS, publicKeyOf, signManifest, verifyManifest } from "./ota-manifest";

export const NATIVE_MANIFEST_KIND = "moduo-native-app";
export const NATIVE_MANIFEST_SCHEMA = 1;

const REPO = path.resolve(import.meta.dirname, "../..");
const UPDATER = path.join(REPO, "apps/native/crates/updater");
const KEYS_RS = path.join(UPDATER, "src/keys.rs");
export const VECTORS_FILE = path.join(UPDATER, "tests/fixtures/vectors.json");
const TEST_KEY_FILE = path.join(UPDATER, "tests/fixtures/test-key.txt");
const VECTORS_ORIGIN = "https://updates.moduo.app";

export interface NativeManifest {
  kind: typeof NATIVE_MANIFEST_KIND;
  schema: typeof NATIVE_MANIFEST_SCHEMA;
  channel: Channel;
  target: string;
  arch: string;
  build: number;
  version: string;
  gitSha: string;
  file: string;
  size: number;
  sha256: string;
  minOs: string;
  keyId: string;
}

/** A trusted key: its id and raw 32-byte ed25519 public key. */
export interface NativeKey {
  id: string;
  publicKey: Uint8Array;
}

// ── Field checks: the same rules as updater/src/manifest.rs ─────────────────────────────────────

const NAME = /^[a-z0-9_]+$/;
const FILE = /^(?!\.)[A-Za-z0-9._-]{1,128}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const KEY_ID = /^[0-9a-f]{8}$/;
// Printable ASCII without quotes or backslashes, so JSON.stringify and serde_json write the
// same bytes (no escapes); a git sha is 7 to 40 hex; a macOS version is dotted numbers.
const VERSION = /^[\x21\x23-\x5b\x5d-\x7e]{1,64}$/;
const GIT_SHA = /^[0-9a-f]{7,40}$/;
const MIN_OS = /^\d{1,3}(\.\d{1,3}){0,2}$/;

function fail(name: string, value: unknown, rule: string): never {
  throw new Error(`${name} must be ${rule}, got ${JSON.stringify(value)}`);
}

function positiveInteger(name: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    fail(name, value, "a positive integer");
  }
  return value;
}

function matching(name: string, value: unknown, re: RegExp, rule: string): string {
  if (typeof value !== "string" || !re.test(value)) fail(name, value, rule);
  return value;
}

function channelOf(value: unknown): Channel {
  if (!(CHANNELS as readonly unknown[]).includes(value)) {
    fail("channel", value, "staging or production");
  }
  return value as Channel;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** A public key's id: the first 8 lowercase hex of its sha256. */
export function keyIdOf(publicKey: Uint8Array): string {
  return sha256Hex(publicKey).slice(0, 8);
}

// ── The manifest ────────────────────────────────────────────────────────────────────────────────

function checked(m: NativeManifest): NativeManifest {
  return {
    kind: NATIVE_MANIFEST_KIND,
    schema: NATIVE_MANIFEST_SCHEMA,
    channel: channelOf(m.channel),
    target: matching("target", m.target, NAME, "lowercase letters, digits and _"),
    arch: matching("arch", m.arch, NAME, "lowercase letters, digits and _"),
    build: positiveInteger("build", m.build),
    version: matching("version", m.version, VERSION, "printable ASCII without quotes"),
    gitSha: matching("gitSha", m.gitSha, GIT_SHA, "7 to 40 lowercase hex"),
    file: matching("file", m.file, FILE, "one plain file name"),
    size: positiveInteger("size", m.size),
    sha256: matching("sha256", m.sha256, SHA256, "64 lowercase hex"),
    minOs: matching("minOs", m.minOs, MIN_OS, "a dotted macOS version"),
    keyId: matching("keyId", m.keyId, KEY_ID, "8 lowercase hex"),
  };
}

/** The manifest for a build's zip. Throws on any field the app would refuse. */
export function nativeManifestFor(input: {
  channel: Channel;
  target: string;
  arch: string;
  build: number;
  version: string;
  gitSha: string;
  file: string;
  bytes: Uint8Array;
  minOs: string;
  keyId: string;
}): NativeManifest {
  return checked({
    kind: NATIVE_MANIFEST_KIND,
    schema: NATIVE_MANIFEST_SCHEMA,
    channel: input.channel,
    target: input.target,
    arch: input.arch,
    build: input.build,
    version: input.version,
    gitSha: input.gitSha,
    file: input.file,
    size: input.bytes.byteLength,
    sha256: sha256Hex(input.bytes),
    minOs: input.minOs,
    keyId: input.keyId,
  });
}

/** The exact bytes that get signed: schema key order, no whitespace. */
export function canonicalNativeManifest(m: NativeManifest): string {
  return JSON.stringify({
    kind: m.kind,
    schema: m.schema,
    channel: m.channel,
    target: m.target,
    arch: m.arch,
    build: m.build,
    version: m.version,
    gitSha: m.gitSha,
    file: m.file,
    size: m.size,
    sha256: m.sha256,
    minOs: m.minOs,
    keyId: m.keyId,
  });
}

/** Reads a manifest-<arch>.json. Throws on anything that isn't a valid, canonical one. */
export function parseNativeManifest(text: string): NativeManifest {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("manifest is not a JSON object");
  }
  const v = raw as NativeManifest;
  if (v.kind !== NATIVE_MANIFEST_KIND) throw new Error(`kind must be ${NATIVE_MANIFEST_KIND}`);
  if (v.schema !== NATIVE_MANIFEST_SCHEMA) {
    throw new Error(`schema must be ${NATIVE_MANIFEST_SCHEMA}`);
  }
  const m = checked(v);
  if (canonicalNativeManifest(m) !== text) throw new Error("manifest is not canonical");
  return m;
}

/** Where the update server serves a build's file (the app accepts no other URL). */
export function downloadUrl(origin: string, channel: Channel, build: number, file: string): string {
  return `${origin}/download/native/${channel}/builds/${build}/${file}`;
}

// ── keys.rs ─────────────────────────────────────────────────────────────────────────────────────

/** A keys.rs tuple line for a key, as the keygen prints it. */
export function keysRsLine(publicKey: Uint8Array): string {
  return `("${keyIdOf(publicKey)}", [${Array.from(publicKey).join(", ")}]),`;
}

/**
 * The key set the app has compiled in for a channel (`const STAGING` / `PRODUCTION` in
 * updater/src/keys.rs), comments ignored. Throws when the list can't be read or a tuple's id
 * isn't its key's.
 */
export function nativeKeysOf(channel: Channel, keysRsText?: string): NativeKey[] {
  const text = (keysRsText ?? readFileSync(KEYS_RS, "utf8"))
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, ""))
    .join("\n");
  const name = channel.toUpperCase();
  const quoted = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const list = new RegExp(`const ${quoted}: &\\[TrustedKey\\] = &\\[([^;]*)\\];`).exec(text);
  if (!list) throw new Error(`keys.rs has no const ${name} list`);
  const keys: NativeKey[] = [];
  for (const t of list[1]!.matchAll(/\(\s*"([^"]*)"\s*,\s*\[([^\]]*)\]\s*,?\s*\)/g)) {
    const bytes = t[2]!
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number);
    if (bytes.length !== 32 || bytes.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) {
      throw new Error(`keys.rs ${name} has a key that is not 32 bytes`);
    }
    const publicKey = Uint8Array.from(bytes);
    if (t[1] !== keyIdOf(publicKey)) {
      throw new Error(`keys.rs ${name}: id ${t[1]} is not its key's (${keyIdOf(publicKey)})`);
    }
    keys.push({ id: t[1]!, publicKey });
  }
  if (list[1]!.replace(/\(\s*"[^"]*"\s*,\s*\[[^\]]*\]\s*,?\s*\)\s*,?/g, "").trim() !== "") {
    throw new Error(`keys.rs ${name} has something other than ("<id>", [<bytes>]) tuples`);
  }
  return keys;
}

// ── Pack and verify ─────────────────────────────────────────────────────────────────────────────

/**
 * Writes and signs <out>/manifest-<arch>.{json,sig} for a build's zip. Refuses a key whose id
 * isn't `keyId`, so a wrong secret never signs a manifest naming another key.
 */
export function packNative(input: {
  file: string;
  out?: string;
  channel: Channel;
  target: string;
  arch: string;
  build: number;
  version: string;
  gitSha: string;
  minOs: string;
  keyId: string;
  privateKey: string;
}): { manifest: NativeManifest; manifestPath: string; sigPath: string } {
  const actual = keyIdOf(publicKeyOf(input.privateKey));
  if (actual !== input.keyId) {
    throw new Error(`the signing key's id is ${actual}, not --key-id ${input.keyId}`);
  }
  const manifest = nativeManifestFor({
    ...input,
    file: path.basename(input.file),
    bytes: readFileSync(input.file),
  });
  const out = input.out ?? path.dirname(input.file);
  const text = canonicalNativeManifest(manifest);
  const manifestPath = path.join(out, `manifest-${manifest.arch}.json`);
  const sigPath = path.join(out, `manifest-${manifest.arch}.sig`);
  writeFileSync(manifestPath, text);
  writeFileSync(sigPath, signManifest(text, input.privateKey));
  return { manifest, manifestPath, sigPath };
}

/** The problems of one manifest-<arch>.json in `dir`; [] when it's good. */
function checkManifest(dir: string, name: string, channel: Channel, keys: NativeKey[]): string[] {
  const text = readFileSync(path.join(dir, name), "utf8");
  const sigFile = path.join(dir, name.replace(/\.json$/, ".sig"));
  if (!existsSync(sigFile)) return [`${name}: its .sig is missing`];
  const sig = readFileSync(sigFile, "utf8");

  // 1. A key in the set signed the exact bytes, before anything else is read.
  const signer = keys.find((k) => verifyManifest(text, sig, k.publicKey));
  if (!signer) return [`${name}: no ${channel} key signed it`];

  // 2. A canonical manifest naming that key, for this channel.
  let m: NativeManifest;
  try {
    m = parseNativeManifest(text);
  } catch (err) {
    return [`${name}: ${(err as Error).message}`];
  }
  const errors: string[] = [];
  if (m.keyId !== signer.id) errors.push(`${name}: names key ${m.keyId}, signed by ${signer.id}`);
  if (m.channel !== channel) errors.push(`${name}: channel ${m.channel}, not ${channel}`);
  if (name !== `manifest-${m.arch}.json`) errors.push(`${name}: names arch ${m.arch}`);

  // 3. The zip it names, beside it.
  const zip = path.join(dir, m.file);
  if (!existsSync(zip)) return [...errors, `${name}: ${m.file} is missing`];
  const bytes = readFileSync(zip);
  if (bytes.byteLength !== m.size) {
    errors.push(`${name}: ${m.file} is ${bytes.byteLength} bytes, the manifest says ${m.size}`);
  } else if (sha256Hex(bytes) !== m.sha256) {
    errors.push(`${name}: ${m.file}'s sha256 does not match`);
  }
  return errors;
}

/**
 * Checks every manifest-<arch>.json in `dir` as the app will: a key in the set signed it, it
 * is canonical and names that key, its channel, and the zip beside it has its size and hash.
 * Returns the problems; [] when all is good.
 */
export function verifyNativeDir(input: {
  dir: string;
  channel: Channel;
  keys: NativeKey[];
}): string[] {
  const names = readdirSync(input.dir).filter((n) => /^manifest-[a-z0-9_]+\.json$/.test(n));
  if (names.length === 0) return [`${input.dir} has no manifest-<arch>.json`];
  return names.flatMap((name) => checkManifest(input.dir, name, input.channel, input.keys));
}

// ── Shared test vectors ─────────────────────────────────────────────────────────────────────────

/** The throwaway test key (PKCS8 PEM) from its committed seed. Never a channel key. */
export function testPrivateKey(): string {
  const seed = readFileSync(TEST_KEY_FILE, "utf8")
    .split("\n")
    .find((line) => /^[0-9a-f]{64}$/.test(line.trim()))
    ?.trim();
  if (!seed) throw new Error(`${TEST_KEY_FILE} has no 64-hex seed line`);
  // PKCS8 for an ed25519 seed: a fixed 16-byte prefix, then the 32 bytes.
  const der = Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"),
    Buffer.from(seed, "hex"),
  ]);
  return createPrivateKey({ key: der, format: "der", type: "pkcs8" })
    .export({ type: "pkcs8", format: "pem" })
    .toString();
}

/** vectors.json as `vectors --write` writes it. ed25519 is deterministic, so this is stable. */
export function vectorsJson(): string {
  const pem = testPrivateKey();
  const publicKey = publicKeyOf(pem);
  const keyId = keyIdOf(publicKey);
  const zip = (arch: string) => new TextEncoder().encode(`Moduo Native ${arch} test zip`);
  const of = (channel: Channel, arch: string, build: number, version: string) =>
    nativeManifestFor({
      channel,
      target: "darwin",
      arch,
      build,
      version,
      gitSha: "0123456789abcdef0123456789abcdef01234567",
      file: `Moduo-Native_${arch}.zip`,
      bytes: zip(arch),
      minOs: "13.0",
      keyId,
    });
  const signed = (name: string, m: NativeManifest) => {
    const manifest = canonicalNativeManifest(m);
    return {
      name,
      manifest,
      signature: signManifest(manifest, pem),
      url: downloadUrl(VECTORS_ORIGIN, m.channel, m.build, m.file),
      verifies: true,
    };
  };
  const staging = signed(
    "staging-aarch64",
    of("staging", "aarch64", 1765400000, "2026.1211.0-rc.12"),
  );
  const production = signed(
    "production-x86_64",
    of("production", "x86_64", 1765486400, "2026.1212.0"),
  );
  const tampered = {
    ...staging,
    name: "tampered-version",
    manifest: staging.manifest.replace("rc.12", "rc.13"),
    verifies: false,
  };
  const vectors = {
    note: "Generated by `bun scripts/release/native-manifest.ts vectors --write` with the throwaway test key in test-key.txt. Never a channel key.",
    keyId,
    publicKey: Array.from(publicKey),
    origin: VECTORS_ORIGIN,
    cases: [staging, production, tampered],
  };
  return `${JSON.stringify(vectors, null, 2)}\n`;
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────

function flags(args: string[]): Record<string, string> {
  // No prototype: a flag named like "__proto__" stays a plain key.
  const out: Record<string, string> = Object.create(null);
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]!;
    const value = args[i + 1];
    if (!name.startsWith("--") || value === undefined) throw new Error(`bad argument ${name}`);
    out[name.slice(2)] = value;
  }
  return out;
}

const USAGE = `usage:
  bun scripts/release/native-manifest.ts pack --file <zip> --channel <staging|production> --target <t>
      --arch <a> --build <n> --version <v> --git-sha <sha> --min-os <v> --key-id <id> [--out <dir>]
  bun scripts/release/native-manifest.ts verify --dir <dir> --channel <staging|production>
  bun scripts/release/native-manifest.ts vectors [--write]`;

const PACK_FLAGS = [
  "file",
  "channel",
  "target",
  "arch",
  "build",
  "version",
  "git-sha",
  "min-os",
  "key-id",
];

function runPack(f: Record<string, string>): number {
  const key = process.env.MODUO_NATIVE_KEY ?? "";
  if (key.trim() === "") {
    console.error("::error::MODUO_NATIVE_KEY is empty: nothing to sign with.");
    return 1;
  }
  const { manifestPath, sigPath } = packNative({
    file: f.file!,
    out: f.out,
    channel: channelOf(f.channel),
    target: f.target!,
    arch: f.arch!,
    build: Number(f.build),
    version: f.version!,
    gitSha: f["git-sha"]!,
    minOs: f["min-os"]!,
    keyId: f["key-id"]!,
    privateKey: key,
  });
  console.log(`${manifestPath}: ${readFileSync(manifestPath, "utf8")}`);
  console.log(`${sigPath}`);
  return 0;
}

function runVerify(f: Record<string, string>): number {
  const channel = channelOf(f.channel);
  const keys = nativeKeysOf(channel);
  if (keys.length === 0) {
    console.log(
      `::notice::apps/native/crates/updater/src/keys.rs has no ${channel} key yet, so no app would accept this build.`,
    );
    return 3;
  }
  const errors = verifyNativeDir({ dir: f.dir!, channel, keys });
  for (const e of errors) console.error(`::error::${e}`);
  if (errors.length > 0) return 1;
  console.log(`${f.dir}: verifies with the ${channel} keys in keys.rs`);
  return 0;
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  if (
    command === "vectors" &&
    (rest.length === 0 || (rest.length === 1 && rest[0] === "--write"))
  ) {
    const json = vectorsJson();
    if (rest[0] === "--write") {
      writeFileSync(VECTORS_FILE, json);
      console.log(`wrote ${VECTORS_FILE}`);
    } else {
      process.stdout.write(json);
    }
    return 0;
  }
  let f: Record<string, string>;
  try {
    f = flags(rest);
  } catch (err) {
    console.error(`${(err as Error).message}\n${USAGE}`);
    return 2;
  }
  if (command === "pack" && PACK_FLAGS.every((name) => f[name])) return runPack(f);
  if (command === "verify" && f.dir && f.channel) return runVerify(f);
  console.error(USAGE);
  return 2;
}

if (import.meta.main) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (err) {
    console.error(`::error::${(err as Error).message}`);
    process.exit(1);
  }
}

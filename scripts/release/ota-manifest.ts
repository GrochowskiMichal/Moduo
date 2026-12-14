#!/usr/bin/env bun
// The signed OTA UI bundle (specs/ship-fast.md, SF-4). The desktop shell (SF-3) reads what this
// writes, byte for byte:
//
//   bundle-manifest.json  the built-in UI's own manifest, inside every desktop build's dist:
//                         {build, version, gitSha, minNativeApi} (bundle/manifest.rs BuiltinManifest)
//   bundle.zip            the desktop-target dist folder's contents
//   manifest.json         {kind, schema, channel, build, version, gitSha, minNativeApi, zipSha256,
//                         zipSize}, in that key order, no whitespace (bundle/manifest.rs Manifest)
//   manifest.sig          standard base64 of the channel key's 64-byte ed25519 signature over
//                         manifest.json's exact bytes (bundle/keys.rs verify)
//
// Each channel has its own key: the private half is MODUO_OTA_KEY_STAGING / _PRODUCTION in the
// `desktop-signing` environment, the public half is compiled into the shell (bundle/keys.rs).
// ota-keygen.ts makes both. A channel whose keys.rs arm is still `None` accepts no bundle.
//
//   bun scripts/release/ota-manifest.ts builtin --dist <dir> [--native-api <native_api.rs>]
//       writes <dist>/bundle-manifest.json from MODUO_BUNDLE_BUILD, MODUO_VERSION, MODUO_BUILD
//       and NATIVE_API (by default from the desktop app next to <dist>: apps/desktop/…)
//   bun scripts/release/ota-manifest.ts pack --dist <dir> --out <dir> --channel <c>
//       zips, writes and signs the three files with MODUO_OTA_KEY (PEM, or base64 of the PEM)
//   bun scripts/release/ota-manifest.ts verify --dir <dir> --channel <c>
//       checks them against the key in keys.rs, as the shell will
//
// Exit 0: done. 1: failed. 2: usage. 3 (verify): keys.rs has no key for the channel yet, so no
// shell would accept the bundle; CI skips publishing.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  sign,
  verify,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MANIFEST_KIND = "moduo-ota-bundle";
export const MANIFEST_SCHEMA = 1;
export const CHANNELS = ["staging", "production"] as const;
export type Channel = (typeof CHANNELS)[number];

const REPO = path.resolve(import.meta.dirname, "../..");
const KEYS_RS = path.join(REPO, "apps/desktop/src-tauri/src/bundle/keys.rs");

export interface Manifest {
  kind: typeof MANIFEST_KIND;
  schema: typeof MANIFEST_SCHEMA;
  channel: Channel;
  build: number;
  version: string;
  gitSha: string;
  minNativeApi: number;
  zipSha256: string;
  zipSize: number;
}

export interface BuiltinManifest {
  build: number;
  version: string;
  gitSha: string;
  minNativeApi: number;
}

// ── Field checks: each rule in one place ────────────────────────────────────────────────────────

function isChannel(value: unknown): value is Channel {
  return typeof value === "string" && (CHANNELS as readonly string[]).includes(value);
}

function positiveInteger(name: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got ${JSON.stringify(value)}`);
  }
  return value;
}

function nonEmptyString(name: string, value: unknown): string {
  if (typeof value !== "string" || value === "") {
    throw new Error(`${name} must be a non-empty string, got ${JSON.stringify(value)}`);
  }
  return value;
}

function channelOf(value: unknown): Channel {
  if (!isChannel(value)) {
    throw new Error(`channel must be staging or production, got ${JSON.stringify(value)}`);
  }
  return value;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

// ── The manifest ────────────────────────────────────────────────────────────────────────────────

/** The signed manifest for a zip. Throws on any field the shell would refuse. */
export function manifestFor(input: {
  channel: Channel;
  build: number;
  version: string;
  gitSha: string;
  minNativeApi: number;
  zip: Uint8Array;
}): Manifest {
  return {
    kind: MANIFEST_KIND,
    schema: MANIFEST_SCHEMA,
    channel: channelOf(input.channel),
    build: positiveInteger("build", input.build),
    version: nonEmptyString("version", input.version),
    gitSha: nonEmptyString("gitSha", input.gitSha),
    minNativeApi: positiveInteger("minNativeApi", input.minNativeApi),
    zipSha256: sha256Hex(input.zip),
    zipSize: input.zip.byteLength,
  };
}

/** The exact bytes that get signed: schema key order, no whitespace. */
export function canonicalManifest(m: Manifest): string {
  return JSON.stringify({
    kind: m.kind,
    schema: m.schema,
    channel: m.channel,
    build: m.build,
    version: m.version,
    gitSha: m.gitSha,
    minNativeApi: m.minNativeApi,
    zipSha256: m.zipSha256,
    zipSize: m.zipSize,
  });
}

/** Reads a manifest.json. Throws on anything that isn't a valid one. */
export function parseManifest(text: string): Manifest {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("manifest is not a JSON object");
  }
  const v = raw as Record<string, unknown>;
  if (v.kind !== MANIFEST_KIND) throw new Error(`kind must be ${MANIFEST_KIND}`);
  if (v.schema !== MANIFEST_SCHEMA) throw new Error(`schema must be ${MANIFEST_SCHEMA}`);
  const zipSha256 = nonEmptyString("zipSha256", v.zipSha256);
  if (!/^[0-9a-f]{64}$/.test(zipSha256)) throw new Error("zipSha256 must be 64 lowercase hex");
  if (typeof v.zipSize !== "number" || !Number.isSafeInteger(v.zipSize) || v.zipSize < 0) {
    throw new Error("zipSize must be a non-negative integer");
  }
  return {
    kind: MANIFEST_KIND,
    schema: MANIFEST_SCHEMA,
    channel: channelOf(v.channel),
    build: positiveInteger("build", v.build),
    version: nonEmptyString("version", v.version),
    gitSha: nonEmptyString("gitSha", v.gitSha),
    minNativeApi: positiveInteger("minNativeApi", v.minNativeApi),
    zipSha256,
    zipSize: v.zipSize,
  };
}

// ── Keys and signatures ─────────────────────────────────────────────────────────────────────────

/** The private key from a secret: PEM, or the base64 of the PEM. */
function privateKeyOf(secret: string): KeyObject {
  const text = secret.trim();
  const pem = text.startsWith("-----BEGIN")
    ? text
    : Buffer.from(text, "base64").toString("utf8").trim();
  if (!pem.startsWith("-----BEGIN"))
    throw new Error("the signing key is neither PEM nor base64 PEM");
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("the signing key is not ed25519");
  return key;
}

/** The raw 32-byte ed25519 public key of a private key (PEM or base64 PEM). */
export function publicKeyOf(privateKey: string): Uint8Array<ArrayBuffer> {
  const jwk = createPublicKey(privateKeyOf(privateKey)).export({ format: "jwk" });
  return Uint8Array.from(Buffer.from(jwk.x!, "base64url"));
}

/** Standard base64 of the ed25519 signature over the manifest's exact bytes. */
export function signManifest(text: string, privateKey: string): string {
  return sign(null, Buffer.from(text, "utf8"), privateKeyOf(privateKey)).toString("base64");
}

/** True when `sigB64` is `publicKey`'s signature over `text`. False on anything malformed. */
export function verifyManifest(text: string, sigB64: string, publicKey: Uint8Array): boolean {
  try {
    const sigText = sigB64.trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(sigText)) return false;
    const signature = Buffer.from(sigText, "base64");
    if (signature.byteLength !== 64 || publicKey.byteLength !== 32) return false;
    const key = createPublicKey({
      key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(publicKey).toString("base64url") },
      format: "jwk",
    });
    return verify(null, Buffer.from(text, "utf8"), key, signature);
  } catch {
    return false;
  }
}

/**
 * The public key the shell has compiled in for a channel (the `Channel::<Name> => …` arm of
 * bundle/keys.rs), or null while that arm is `None`. Throws when the arm can't be read.
 */
export function shellPublicKey(channel: Channel, keysRsText?: string): Uint8Array | null {
  const text = keysRsText ?? readFileSync(KEYS_RS, "utf8");
  const name = channel === "staging" ? "Staging" : "Production";
  const arm = new RegExp(`Channel::${name}\\s*=>\\s*(None|Some\\(\\s*\\[([^\\]]*)\\]\\s*\\))`).exec(
    text,
  );
  if (!arm) throw new Error(`keys.rs has no Channel::${name} arm`);
  if (arm[1] === "None") return null;
  const bytes = arm[2]!
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
  if (bytes.length !== 32 || bytes.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) {
    throw new Error(`keys.rs Channel::${name} is not 32 bytes`);
  }
  return Uint8Array.from(bytes);
}

// ── The built-in manifest ───────────────────────────────────────────────────────────────────────

/** bundle-manifest.json for a desktop build's dist. Throws on a non-positive build. */
export function builtinManifest(input: BuiltinManifest): string {
  const m: BuiltinManifest = {
    build: positiveInteger("build", input.build),
    version: nonEmptyString("version", input.version),
    gitSha: nonEmptyString("gitSha", input.gitSha),
    minNativeApi: positiveInteger("minNativeApi", input.minNativeApi),
  };
  return `${JSON.stringify(m)}\n`;
}

function parseBuiltin(text: string): BuiltinManifest {
  const v = JSON.parse(text) as Record<string, unknown>;
  return {
    build: positiveInteger("build", v.build),
    version: nonEmptyString("version", v.version),
    gitSha: nonEmptyString("gitSha", v.gitSha),
    minNativeApi: positiveInteger("minNativeApi", v.minNativeApi),
  };
}

/** NATIVE_API from the shell's native_api.rs. */
export function nativeApiOf(nativeApiRs: string): number {
  const m = /pub const NATIVE_API:\s*u32\s*=\s*(\d+)\s*;/.exec(nativeApiRs);
  if (!m) throw new Error("native_api.rs has no `pub const NATIVE_API: u32 = N;`");
  return positiveInteger("NATIVE_API", Number(m[1]));
}

// ── Pack and verify ─────────────────────────────────────────────────────────────────────────────

/**
 * Packs a desktop build's dist into <out>/{bundle.zip,manifest.json,manifest.sig}. The build,
 * version, gitSha and minNativeApi come from <dist>/bundle-manifest.json; a dist without one
 * (a web build) is refused.
 */
export async function pack(input: {
  dist: string;
  out: string;
  channel: Channel;
  privateKey: string;
}): Promise<Manifest> {
  const dist = path.resolve(input.dist);
  const out = path.resolve(input.out);
  const channel = channelOf(input.channel);

  // 1. The built-in manifest: only a desktop build has one.
  const builtinFile = path.join(dist, "bundle-manifest.json");
  if (!existsSync(builtinFile)) {
    throw new Error(`${builtinFile} is missing: only a desktop build (with builtin) can be packed`);
  }
  const builtin = parseBuiltin(readFileSync(builtinFile, "utf8"));

  // 2. The zip: the dist folder's contents, without extra file attributes.
  mkdirSync(out, { recursive: true });
  const zipFile = path.join(out, "bundle.zip");
  rmSync(zipFile, { force: true });
  const zip = Bun.spawn(["zip", "-r", "-X", "-q", zipFile, "."], {
    cwd: dist,
    stdout: "inherit",
    stderr: "inherit",
  });
  if ((await zip.exited) !== 0) throw new Error(`zip failed (exit ${zip.exitCode})`);
  const zipBytes = readFileSync(zipFile);

  // 3. The manifest, then its signature over the exact bytes written.
  const manifest = manifestFor({ ...builtin, channel, zip: zipBytes });
  const text = canonicalManifest(manifest);
  writeFileSync(path.join(out, "manifest.json"), text);
  writeFileSync(path.join(out, "manifest.sig"), signManifest(text, input.privateKey));
  return manifest;
}

/** Checks a packed directory as the shell will. Returns the problems; [] when it's good. */
export function verifyBundle(input: {
  dir: string;
  channel: Channel;
  publicKey: Uint8Array;
}): string[] {
  const read = (name: string) => {
    const file = path.join(input.dir, name);
    return existsSync(file) ? readFileSync(file) : null;
  };
  const zip = read("bundle.zip");
  const manifestBytes = read("manifest.json");
  const sig = read("manifest.sig");
  const missing = [
    zip ? null : "bundle.zip is missing",
    manifestBytes ? null : "manifest.json is missing",
    sig ? null : "manifest.sig is missing",
  ].filter((e): e is string => e !== null);
  if (missing.length > 0) return missing;

  const errors: string[] = [];
  const text = manifestBytes!.toString("utf8");

  // 1. The signature, with this channel's key.
  if (!verifyManifest(text, sig!.toString("utf8"), input.publicKey)) {
    errors.push(`manifest.sig does not verify with the ${input.channel} key`);
  }

  // 2. The manifest itself.
  let manifest: Manifest;
  try {
    manifest = parseManifest(text);
  } catch (err) {
    errors.push(`manifest.json is invalid: ${(err as Error).message}`);
    return errors;
  }
  if (canonicalManifest(manifest) !== text) errors.push("manifest.json is not canonical");

  // 3. The channel it names.
  if (manifest.channel !== input.channel) {
    errors.push(`manifest.json names channel ${manifest.channel}, not ${input.channel}`);
  }

  // 4. The zip it names.
  if (manifest.zipSize !== zip!.byteLength) {
    errors.push(`bundle.zip is ${zip!.byteLength} bytes, the manifest says ${manifest.zipSize}`);
  }
  if (manifest.zipSha256 !== sha256Hex(zip!)) {
    errors.push("bundle.zip's sha256 does not match the manifest");
  }
  return errors;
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
  bun scripts/release/ota-manifest.ts builtin --dist <dir> [--native-api <native_api.rs>]
  bun scripts/release/ota-manifest.ts pack --dist <dir> --out <dir> --channel <staging|production>
  bun scripts/release/ota-manifest.ts verify --dir <dir> --channel <staging|production>`;

type Flags = Record<string, string>;

function runBuiltin(f: Flags): number {
  // The desktop app beside the dist (<repo>/apps/app/dist → <repo>/apps/desktop), so this
  // works when the script itself comes from another checkout (_desktop-release.yml's .ci).
  const nativeApiFile =
    f["native-api"] ?? path.resolve(f.dist!, "../../desktop/src-tauri/src/native_api.rs");
  // A native build of a commit from before SF-3 has no NATIVE_API, and its shell takes no
  // OTA bundles: build it as before, without a manifest.
  if (!existsSync(nativeApiFile)) {
    console.log(
      `::notice::No ${nativeApiFile}: this shell predates OTA bundles; no bundle-manifest.json.`,
    );
    return 0;
  }
  const text = builtinManifest({
    build: Number(process.env.MODUO_BUNDLE_BUILD ?? ""),
    version: process.env.MODUO_VERSION ?? "",
    gitSha: process.env.MODUO_BUILD ?? "",
    minNativeApi: nativeApiOf(readFileSync(nativeApiFile, "utf8")),
  });
  const file = path.join(f.dist!, "bundle-manifest.json");
  writeFileSync(file, text);
  console.log(`${file}: ${text.trim()}`);
  return 0;
}

async function runPack(f: Flags, channel: Channel): Promise<number> {
  const key = process.env.MODUO_OTA_KEY ?? "";
  if (key.trim() === "") {
    console.error("::error::MODUO_OTA_KEY is empty: nothing to sign with.");
    return 1;
  }
  const manifest = await pack({ dist: f.dist!, out: f.out!, channel, privateKey: key });
  console.log(canonicalManifest(manifest));
  return 0;
}

function runVerify(f: Flags, channel: Channel): number {
  const publicKey = shellPublicKey(channel);
  if (!publicKey) {
    console.log(
      `::notice::apps/desktop/src-tauri/src/bundle/keys.rs has no ${channel} key yet, so no shell would accept this bundle; not publishing it.`,
    );
    return 3;
  }
  const errors = verifyBundle({ dir: f.dir!, channel, publicKey });
  for (const e of errors) console.error(`::error::${e}`);
  if (errors.length > 0) return 1;
  console.log(`${f.dir}: verifies with the ${channel} key in keys.rs`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  let f: Flags;
  try {
    f = flags(rest);
  } catch (err) {
    console.error(`${(err as Error).message}\n${USAGE}`);
    return 2;
  }
  const channel = isChannel(f.channel) ? f.channel : null;
  if (command === "builtin" && f.dist) return runBuiltin(f);
  if (command === "pack" && f.dist && f.out && channel) return runPack(f, channel);
  if (command === "verify" && f.dir && channel) return runVerify(f, channel);
  console.error(USAGE);
  return 2;
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (err) {
    console.error(`::error::${(err as Error).message}`);
    process.exit(1);
  }
}

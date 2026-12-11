#!/usr/bin/env bun
// Makes the per-channel ed25519 keys that sign OTA UI bundles (specs/ship-fast.md, SF-4) or, with
// `--product native`, Moduo Native's update manifests (specs/native-distribution.md, ND-3). Run it
// once per product, on a founder's machine:
//
//   1. refuse an --out inside this repository (the repo is public)
//   2. refuse when either key file already exists (never overwrite a key)
//   3. write <out>/MODUO_<OTA|NATIVE>_KEY_STAGING.pem and …_PRODUCTION.pem (PKCS8 PEM, owner-only)
//   4. print only public material: the `gh secret set` commands that upload each file to the
//      `desktop-signing` environment, and the lines for the product's keys.rs: `Some([..])` for
//      apps/desktop/src-tauri/src/bundle/keys.rs, `("<key id>", [..]),` tuples for
//      apps/native/crates/updater/src/keys.rs (a native channel trusts a set: add, never replace,
//      when rotating)
//
// The private halves never reach stdout. Delete the files once uploaded, or keep them offline.
//
//   bun scripts/release/ota-keygen.ts [--product ota|native] [--out <dir>]
//       (default product ota; default out ~/.moduo-ota-keys or ~/.moduo-native-keys)
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { keysRsLine } from "./native-manifest";
import { type Channel, CHANNELS, publicKeyOf } from "./ota-manifest";

const REPO = path.resolve(import.meta.dirname, "../..");

/** The real path of `p`, resolving symlinks in the part that already exists. */
function realPathOf(p: string): string {
  let existing = path.resolve(p);
  const rest: string[] = [];
  while (!existsSync(existing)) {
    rest.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  return path.join(realpathSync(existing), ...rest);
}

export type Product = "ota" | "native";
export const PRODUCTS: readonly Product[] = ["ota", "native"];

const secretFor = (product: Product, channel: Channel) =>
  `MODUO_${product.toUpperCase()}_KEY_${channel.toUpperCase()}`;

const fileFor = (product: Product, out: string, channel: Channel) =>
  path.join(out, `${secretFor(product, channel)}.pem`);

/** Writes both channels' OTA keys to `out` and returns their raw 32-byte public keys. */
export function generateOtaKeys(input: {
  out: string;
  log: (line: string) => void;
}): Record<Channel, Uint8Array> {
  return generateKeys({ ...input, product: "ota" });
}

/** Writes both channels' keys for a product to `out` and returns their raw public keys. */
export function generateKeys(input: {
  product: Product;
  out: string;
  log: (line: string) => void;
}): Record<Channel, Uint8Array> {
  const { product } = input;
  const out = realPathOf(input.out);

  // 1. Never inside the repository.
  const repo = realpathSync(REPO);
  if (out === repo || out.startsWith(repo + path.sep)) {
    throw new Error(`${out} is inside the repository; write the keys somewhere outside it`);
  }

  // 2. Never over an existing key: check both before writing either.
  for (const channel of CHANNELS) {
    if (existsSync(fileFor(product, out, channel))) {
      throw new Error(`${fileFor(product, out, channel)} already exists; not overwriting it`);
    }
  }

  // 3. One key per channel, owner-only.
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const keys = {} as Record<Channel, Uint8Array>;
  for (const channel of CHANNELS) {
    const { privateKey } = generateKeyPairSync("ed25519");
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const file = fileFor(product, out, channel);
    writeFileSync(file, pem, { mode: 0o600, flag: "wx" });
    chmodSync(file, 0o600);
    keys[channel] = publicKeyOf(pem);
  }

  // 4. Public material and instructions only.
  input.log(`Wrote the staging and production signing keys to ${out} (owner-only).`);
  input.log("");
  input.log("Upload each to the desktop-signing environment:");
  for (const channel of CHANNELS) {
    const name = secretFor(product, channel);
    input.log(`  gh secret set ${name} --env desktop-signing < ${fileFor(product, out, channel)}`);
  }
  input.log("");
  if (product === "native") {
    input.log("Then add each key to its list in apps/native/crates/updater/src/keys.rs:");
    input.log(`    STAGING:    ${keysRsLine(keys.staging)}`);
    input.log(`    PRODUCTION: ${keysRsLine(keys.production)}`);
  } else {
    input.log("Then paste the public keys into apps/desktop/src-tauri/src/bundle/keys.rs:");
    input.log(`        Channel::Staging => Some([${Array.from(keys.staging).join(", ")}]),`);
    input.log(`        Channel::Production => Some([${Array.from(keys.production).join(", ")}]),`);
  }
  input.log("");
  input.log("Once uploaded, delete the files or keep them offline.");
  return keys;
}

const USAGE = "usage: bun scripts/release/ota-keygen.ts [--product ota|native] [--out <dir>]";

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]!;
    const value = args[i + 1];
    if (!["--out", "--product"].includes(name) || !value || name.slice(2) in flags) {
      console.error(USAGE);
      process.exit(2);
    }
    flags[name.slice(2)] = value;
  }
  const product = (flags.product ?? "ota") as Product;
  if (!PRODUCTS.includes(product)) {
    console.error(USAGE);
    process.exit(2);
  }
  const out = flags.out ?? path.join(os.homedir(), `.moduo-${product}-keys`);
  try {
    generateKeys({ product, out, log: (line) => console.log(line) });
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
}

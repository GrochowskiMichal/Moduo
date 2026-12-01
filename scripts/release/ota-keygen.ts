#!/usr/bin/env bun
// Makes the per-channel ed25519 keys that sign OTA UI bundles (specs/ship-fast.md, SF-4). Run it
// once, on a founder's machine:
//
//   1. refuse an --out inside this repository (the repo is public)
//   2. refuse when either key file already exists (never overwrite a key)
//   3. write <out>/MODUO_OTA_KEY_STAGING.pem and <out>/MODUO_OTA_KEY_PRODUCTION.pem
//      (PKCS8 PEM, owner-only)
//   4. print only public material: the `gh secret set` commands that upload each file to the
//      `desktop-signing` environment, and the `Some([..])` lines for
//      apps/desktop/src-tauri/src/bundle/keys.rs
//
// The private halves never reach stdout. Delete the files once uploaded, or keep them offline.
//
//   bun scripts/release/ota-keygen.ts [--out <dir>]   (default ~/.moduo-ota-keys)
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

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

const fileFor = (out: string, channel: Channel) =>
  path.join(out, `MODUO_OTA_KEY_${channel.toUpperCase()}.pem`);

/** Writes both channels' keys to `out` and returns their raw 32-byte public keys. */
export function generateOtaKeys(input: {
  out: string;
  log: (line: string) => void;
}): Record<Channel, Uint8Array> {
  const out = realPathOf(input.out);

  // 1. Never inside the repository.
  const repo = realpathSync(REPO);
  if (out === repo || out.startsWith(repo + path.sep)) {
    throw new Error(`${out} is inside the repository; write the keys somewhere outside it`);
  }

  // 2. Never over an existing key: check both before writing either.
  for (const channel of CHANNELS) {
    if (existsSync(fileFor(out, channel))) {
      throw new Error(`${fileFor(out, channel)} already exists; not overwriting it`);
    }
  }

  // 3. One key per channel, owner-only.
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const keys = {} as Record<Channel, Uint8Array>;
  for (const channel of CHANNELS) {
    const { privateKey } = generateKeyPairSync("ed25519");
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const file = fileFor(out, channel);
    writeFileSync(file, pem, { mode: 0o600, flag: "wx" });
    chmodSync(file, 0o600);
    keys[channel] = publicKeyOf(pem);
  }

  // 4. Public material and instructions only.
  input.log(`Wrote the staging and production signing keys to ${out} (owner-only).`);
  input.log("");
  input.log("Upload each to the desktop-signing environment:");
  for (const channel of CHANNELS) {
    const name = `MODUO_OTA_KEY_${channel.toUpperCase()}`;
    input.log(`  gh secret set ${name} --env desktop-signing < ${fileFor(out, channel)}`);
  }
  input.log("");
  input.log("Then paste the public keys into apps/desktop/src-tauri/src/bundle/keys.rs:");
  input.log(`        Channel::Staging => Some([${Array.from(keys.staging).join(", ")}]),`);
  input.log(`        Channel::Production => Some([${Array.from(keys.production).join(", ")}]),`);
  input.log("");
  input.log("Once uploaded, delete the files or keep them offline.");
  return keys;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--out");
  if ((i >= 0 && !args[i + 1]) || args.length !== (i >= 0 ? 2 : 0)) {
    console.error("usage: bun scripts/release/ota-keygen.ts [--out <dir>]");
    process.exit(2);
  }
  const out = i >= 0 ? args[i + 1]! : path.join(os.homedir(), ".moduo-ota-keys");
  try {
    generateOtaKeys({ out, log: (line) => console.log(line) });
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
}

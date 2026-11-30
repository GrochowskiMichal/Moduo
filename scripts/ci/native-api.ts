/**
 * The desktop shell's NATIVE_API lock (SF-3, specs/ship-fast.md).
 *
 * NATIVE_API (apps/desktop/src-tauri/src/native_api.rs) is the level of what the UI can
 * call in the shell: the `generate_handler!` commands, the plugins and the capabilities.
 * An OTA UI bundle names the lowest level it runs on, and an older shell never serves it.
 * `native-api.lock` holds a hash of that surface, so changing it without a bump fails.
 *
 * CLI:
 *   bun scripts/ci/native-api.ts           prints what's wrong and exits 1, if anything
 *   bun scripts/ci/native-api.ts --write   refreshes the lock after a NATIVE_API bump
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SHELL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../apps/desktop/src-tauri",
);
const LOCK = path.join(SHELL, "native-api.lock");
const WRITE = "run `bun scripts/ci/native-api.ts --write`";

export interface ShellSurface {
  libRs: string;
  cargoToml: string;
  /** Capability file name → its JSON text. */
  capabilities: Record<string, string>;
}

export interface NativeApiLock {
  nativeApi: number;
  hash: string;
}

export function readSurface(root: string = SHELL): ShellSurface {
  const dir = path.join(root, "capabilities");
  const capabilities: Record<string, string> = {};
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    capabilities[name] = readFileSync(path.join(dir, name), "utf8");
  }
  return {
    libRs: readFileSync(path.join(root, "src/lib.rs"), "utf8"),
    cargoToml: readFileSync(path.join(root, "Cargo.toml"), "utf8"),
    capabilities,
  };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return Object.fromEntries(
      keys.map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

export function surfaceHash(surface: ShellSurface): string {
  const lib = surface.libRs.replace(/\/\/[^\n]*/g, "");
  const handler = /tauri::generate_handler!\[([\s\S]*?)\]\s*\)/.exec(lib)?.[1] ?? "";
  const commands = [...handler.replace(/\s/g, "").matchAll(/(?:#\[[^\]]*\])*[\w:]+/g)]
    .map((m) => m[0])
    .sort();
  const plugins = [...lib.matchAll(/\.plugin\(\s*([\w:]+)/g)]
    .map((m) => m[1]!.replace(/::new$/, ""))
    .sort();
  const deps = [
    ...new Set(
      [...surface.cargoToml.matchAll(/^\s*(tauri-plugin-[\w-]+)\s*=/gm)].map((m) => m[1]!),
    ),
  ].sort();
  const capabilities = Object.keys(surface.capabilities)
    .sort()
    .map((name) => [name, canonical(JSON.parse(surface.capabilities[name]!))]);
  return createHash("sha256")
    .update(JSON.stringify({ commands, plugins, deps, capabilities }))
    .digest("hex");
}

export function readNativeApi(source?: string): number {
  const text = source ?? readFileSync(path.join(SHELL, "src/native_api.rs"), "utf8");
  const match = /pub\s+const\s+NATIVE_API\s*:\s*u32\s*=\s*(\d+)\s*;/.exec(text);
  if (!match) throw new Error("no `pub const NATIVE_API: u32 = N;` in native_api.rs");
  return Number(match[1]);
}

export function readLock(): NativeApiLock {
  return JSON.parse(readFileSync(LOCK, "utf8")) as NativeApiLock;
}

export function checkLock({
  lock,
  nativeApi,
  hash,
}: {
  lock: NativeApiLock;
  nativeApi: number;
  hash: string;
}): string[] {
  if (nativeApi < lock.nativeApi) {
    return [`NATIVE_API never goes down: it is ${nativeApi}, the lock says ${lock.nativeApi}.`];
  }
  if (nativeApi > lock.nativeApi) {
    return [
      `native-api.lock is stale (NATIVE_API ${nativeApi}, lock ${lock.nativeApi}): ${WRITE}.`,
    ];
  }
  if (hash !== lock.hash) {
    return [
      "The shell's native surface (commands, plugins or capabilities) changed: " +
        `bump NATIVE_API in apps/desktop/src-tauri/src/native_api.rs, then ${WRITE}.`,
    ];
  }
  return [];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const nativeApi = readNativeApi();
  const hash = surfaceHash(readSurface());
  const lock = existsSync(LOCK) ? readLock() : undefined;
  const errors = lock
    ? checkLock({ lock, nativeApi, hash })
    : [`native-api.lock is missing: ${WRITE}.`];
  // --write never stands in for a missing bump: only a stale (or absent) lock is refreshed.
  const writable = !lock || nativeApi > lock.nativeApi || errors.length === 0;
  if (process.argv.includes("--write") && writable) {
    writeFileSync(LOCK, `${JSON.stringify({ nativeApi, hash }, null, 2)}\n`);
    console.log(`native-api.lock: NATIVE_API ${nativeApi}, ${hash}`);
  } else if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exit(1);
  }
}

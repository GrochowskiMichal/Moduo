/**
 * The desktop shell's NATIVE_API lock (SF-3, specs/ship-fast.md).
 *
 * NATIVE_API (apps/desktop/src-tauri/src/native_api.rs) is the level of what the UI can
 * call in the shell: the registered commands and their signatures (argument names and
 * types, return type), the plugins, the capabilities, and the `plugins` and
 * `app.security` sections of tauri.conf.json. Not covered: events the shell emits, and
 * the fields of a command's argument or return types (only their names are hashed), so
 * bump by hand when a payload's shape changes incompatibly.
 * An OTA UI bundle names the lowest level it runs on, and an older shell never serves it.
 * `native-api.lock` holds a hash of that surface, so changing it without a bump fails.
 *
 * CLI:
 *   bun scripts/ci/native-api.ts           prints what's wrong and exits 1, if anything
 *   bun scripts/ci/native-api.ts --write   refreshes the lock after a NATIVE_API bump
 *   bun scripts/ci/native-api.ts --show    prints what the hash covers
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
  /** Every Rust file under `src/` that defines a `#[tauri::command]`, by path. */
  commandSources?: Record<string, string>;
  /** tauri.conf.json's text. */
  tauriConf?: string;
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
  const commandSources: Record<string, string> = {};
  const src = path.join(root, "src");
  for (const rel of readdirSync(src, { recursive: true }) as string[]) {
    if (!rel.endsWith(".rs") || rel.includes(".test.")) continue;
    const text = readFileSync(path.join(src, rel), "utf8");
    if (text.includes("#[tauri::command")) commandSources[rel] = text;
  }
  return {
    libRs: readFileSync(path.join(root, "src/lib.rs"), "utf8"),
    cargoToml: readFileSync(path.join(root, "Cargo.toml"), "utf8"),
    capabilities,
    commandSources,
    tauriConf: readFileSync(path.join(root, "tauri.conf.json"), "utf8"),
  };
}

/** `//` comments to the end of the line, but not `://` inside a URL. */
function stripLineComments(text: string): string {
  return text.replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

/** Split on commas outside `<>`, `()` and `[]`. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if ("<([".includes(char)) depth += 1;
    else if (">)]".includes(char) && !(char === ">" && current.endsWith("-"))) depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  if (current.trim()) parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Arguments Tauri injects; the webview never passes them. */
const INJECTED = /^(?:tauri::)?(?:State|AppHandle|Window|WebviewWindow|Webview)\b/;

/** Each command's JS-visible signature: argument names and types, and the return type. */
function commandSignatures(sources: Record<string, string>): Map<string, string> {
  const signatures = new Map<string, string>();
  const re =
    /#\[tauri::command[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(([\s\S]*?)\)\s*(?:->\s*([^{]+?))?\s*(?:where[^{]*)?\{/g;
  for (const name of Object.keys(sources).sort()) {
    for (const m of stripLineComments(sources[name]!).matchAll(re)) {
      const args = splitTopLevel(m[2]!)
        .map((arg) => arg.replace(/\s+/g, ""))
        .filter((arg) => !INJECTED.test(arg.slice(arg.indexOf(":") + 1).replace(/^&/, "")));
      const ret = (m[3] ?? "()").replace(/\s+/g, "");
      signatures.set(m[1]!, `(${args.join(",")})->${ret}`);
    }
  }
  return signatures;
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

/** What the hash covers, readable: run `bun scripts/ci/native-api.ts --show` to diff it. */
export function describeSurface(surface: ShellSurface) {
  const lib = stripLineComments(surface.libRs);
  const handler = /tauri::generate_handler!\[([\s\S]*?)\]\s*\)/.exec(lib)?.[1] ?? "";
  // The webview calls a command by its last path segment, so the module path is not API.
  const signatures = commandSignatures(surface.commandSources ?? {});
  const commands = [...handler.replace(/\s/g, "").matchAll(/((?:#\[[^\]]*\])*)([\w:]+)/g)]
    .map((m) => {
      const name = m[2]!.split("::").pop()!;
      return `${m[1]}${name}${signatures.get(name) ?? ""}`;
    })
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
  const conf = (surface.tauriConf ? JSON.parse(surface.tauriConf) : {}) as {
    plugins?: unknown;
    app?: { security?: unknown };
  };
  const config = canonical({ plugins: conf.plugins ?? null, security: conf.app?.security ?? null });
  return { commands, plugins, deps, capabilities, config };
}

export function surfaceHash(surface: ShellSurface): string {
  return createHash("sha256")
    .update(JSON.stringify(describeSurface(surface)))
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
      "The shell's native surface (commands and their signatures, plugins, capabilities or tauri.conf.json) changed: " +
        `bump NATIVE_API in apps/desktop/src-tauri/src/native_api.rs, then ${WRITE}.`,
    ];
  }
  return [];
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--show")) {
  console.log(JSON.stringify(describeSurface(readSurface()), null, 2));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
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

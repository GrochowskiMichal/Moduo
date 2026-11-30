/**
 * AC20 (SF-8, specs/ship-fast.md): every key in FLAG_KEYS
 * (apps/app/src/lib/flags.ts) is referenced, as an exact string, by some
 * other non-test file under apps/app/src. A flag whose gate was removed
 * fails CI until its key goes too. Run by scripts/ci/flags.test.ts.
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const APP_SRC = "apps/app/src";
const FLAGS_FILE = `${APP_SRC}/lib/flags.ts`;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** The text between FLAG_KEYS' own braces. */
function registryBody(code: string): string {
  const start = code.match(/\bFLAG_KEYS\s*=\s*\{/);
  if (!start || start.index === undefined) {
    throw new Error("FLAG_KEYS = { … } not found in lib/flags.ts");
  }
  const open = start.index + start[0].length - 1;
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === "{") depth += 1;
    else if (code[i] === "}" && --depth === 0) return code.slice(open + 1, i);
  }
  throw new Error("FLAG_KEYS has no closing brace");
}

/** The body split at its own commas (depth 0), so each part is one entry. */
function topLevelEntries(body: string): string[] {
  const entries: string[] = [];
  let level = 0;
  let from = 0;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    if ("{[(".includes(c)) level += 1;
    else if ("}])".includes(c)) level -= 1;
    else if (c === "," && level === 0) {
      entries.push(body.slice(from, i));
      from = i + 1;
    }
  }
  entries.push(body.slice(from));
  return entries.filter((e) => e.trim() !== "");
}

/**
 * The top-level keys of `FLAG_KEYS = { … }` in lib/flags.ts's source. An entry
 * it can't read (a spread, a computed key) fails rather than hides.
 */
export function declaredFlagKeys(flagsSource: string): string[] {
  return topLevelEntries(registryBody(stripComments(flagsSource))).map((entry) => {
    const m = entry.match(/^\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$]*))\s*:/);
    if (!m) throw new Error(`can't read a FLAG_KEYS entry: ${entry.trim().slice(0, 60)}`);
    return m[1] ?? m[2] ?? m[3];
  });
}

/** Tests and stories don't count as using a flag. */
const isTest = (file: string) => /\.(test|spec|stories)\.[cm]?[jt]sx?$/.test(file);

/** Declared keys that no other non-test file mentions as an exact string literal. */
export function unusedFlagKeys(
  flagsSource: string,
  files: readonly { path: string; text: string }[],
): string[] {
  // A key in a comment ("// TODO useFlag(…)") doesn't count either.
  const sources = files
    .filter((f) => !isTest(f.path) && f.path !== FLAGS_FILE)
    .map((f) => stripComments(f.text));
  return declaredFlagKeys(flagsSource).filter((key) => {
    const literal = new RegExp(`["'\`]${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'\`]`);
    return !sources.some((text) => literal.test(text));
  });
}

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(path.join(ROOT, dir), { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((e) => {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(rel);
      return /\.[cm]?[jt]sx?$/.test(e.name) ? [rel] : [];
    }),
  );
  return nested.flat();
}

/** The check on the repo itself. */
export async function repoUnusedFlagKeys(): Promise<string[]> {
  const flagsSource = await readFile(path.join(ROOT, FLAGS_FILE), "utf8");
  const paths = await walk(APP_SRC);
  const files = await Promise.all(
    paths.map(async (p) => ({ path: p, text: await readFile(path.join(ROOT, p), "utf8") })),
  );
  return unusedFlagKeys(flagsSource, files);
}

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

/** The top-level keys of `FLAG_KEYS = { … }` in lib/flags.ts's source. */
export function declaredFlagKeys(flagsSource: string): string[] {
  const code = stripComments(flagsSource);
  const start = code.match(/\bFLAG_KEYS\s*=\s*\{/);
  if (!start || start.index === undefined)
    throw new Error("FLAG_KEYS = { … } not found in lib/flags.ts");
  let depth = 0;
  let end = -1;
  for (let i = start.index + start[0].length - 1; i < code.length; i += 1) {
    if (code[i] === "{") depth += 1;
    else if (code[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("FLAG_KEYS has no closing brace");
  const body = code.slice(start.index + start[0].length, end);
  const keys: string[] = [];
  for (const m of body.matchAll(
    /(?:^|[{,])\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$-]*))\s*:\s*\{/g,
  )) {
    keys.push(m[1] ?? m[2] ?? m[3]);
  }
  return keys;
}

const isTest = (file: string) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);

/** Declared keys that no other non-test file mentions as an exact string literal. */
export function unusedFlagKeys(
  flagsSource: string,
  files: readonly { path: string; text: string }[],
): string[] {
  const sources = files.filter((f) => !isTest(f.path) && f.path !== FLAGS_FILE).map((f) => f.text);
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

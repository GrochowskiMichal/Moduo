#!/usr/bin/env bun
// Writes apps/app/src/lib/keymap/commands.gen.ts from the one key table,
// apps/app/src/lib/keymap/commands.json (specs/search-and-new.md, SN-1, Assumption 1).
// The generated file holds the ids as a union (a typo fails to compile), the module
// slots the positional "Go to" keys expand into, and `COMMAND_GROUPS`, the groups in
// table order (not Settings' heading order).
//
//   bun run gen:keymap            rewrite the file
//   bun run gen:keymap --check    fail if the file is out of date (gen-commands.test.ts,
//                                 so `bun run verify` catches a table edited without it)

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
export const TABLE_PATH = join(ROOT, "apps/app/src/lib/keymap/commands.json");
export const GEN_PATH = join(ROOT, "apps/app/src/lib/keymap/commands.gen.ts");

type Entry = { id: string; group: string; defaultKeys: unknown[] };

const isPositional = (k: unknown) => typeof k === "object" && k !== null && "positional" in k;

const union = (values: readonly string[]) =>
  values.length === 0 ? "never" : values.map((v) => `\n  | ${JSON.stringify(v)}`).join("");

/** The generated file's text for a parsed table. */
export function generate(table: { commands: Entry[] }): string {
  const ids = table.commands.map((c) => c.id);
  const groups = [...new Set(table.commands.map((c) => c.group))];
  const positional = table.commands.filter((c) => c.defaultKeys.some(isPositional));
  const slots = positional.map((_, i) => `module-${i + 1}`);
  return `// Generated from commands.json by scripts/keymap/gen-commands.ts. Do not edit:
// change the table, then run \`bun run gen:keymap\`.

/** Every command in the key table. */
export type CommandId =${union(ids)};

/** The headings Settings → Keyboard and the ? sheet group commands under, in table order. */
export type CommandGroup =${union(groups)};

/** The commands whose key is their place in the module list (\`{ positional: "Mod+{n}" }\`). */
export type PositionalCommandId =${union(positional.map((c) => c.id))};

/** The bindings the positional commands expand into: the Nth module you may use. */
export type ModuleSlotId =${union(slots)};

export const COMMAND_GROUPS: readonly CommandGroup[] = ${JSON.stringify(groups)};
`;
}

/** The generated text as `bun fmt` writes it, so `--check` and `bun fmt --check` agree. */
export function formatted(raw: string): string {
  const out = Bun.spawnSync(["bun", "fmt", `--stdin-filepath=${GEN_PATH}`], {
    cwd: ROOT,
    stdin: new TextEncoder().encode(raw),
  });
  if (out.exitCode !== 0) throw new Error(`bun fmt failed: ${out.stderr.toString()}`);
  return out.stdout.toString();
}

/** The generated file's text for the table on disk. */
export function expected(): string {
  const table = JSON.parse(readFileSync(TABLE_PATH, "utf8")) as { commands: Entry[] };
  return formatted(generate(table));
}

function main() {
  const text = expected();
  if (process.argv.includes("--check")) {
    if (readFileSync(GEN_PATH, "utf8") !== text) {
      console.error("commands.gen.ts is out of date: run `bun run gen:keymap`.");
      process.exit(1);
    }
    return;
  }
  writeFileSync(GEN_PATH, text);
}

if (import.meta.main) main();

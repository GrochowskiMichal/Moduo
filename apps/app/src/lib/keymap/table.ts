// The one key table (specs/search-and-new.md, SN-1, Assumption 1). Every key the app
// binds is an entry in ./commands.json; the hotkey registry (lib/hotkeys/registry.ts),
// the ? sheet, tooltips and display strings read it from here. Moduo Native reads the
// same JSON (`include_str!`, SN-N1), so the file stays plain data: no functions, no
// platform checks beyond `only`, no module order (positional keys resolve at runtime).
//
// ./commands.gen.ts is generated from the JSON (`bun run gen:keymap`): it gives the ids
// as a union so a typo fails to compile, and `bun run verify` fails when it falls behind.

import type { HotkeyChord as Hotkey } from "@tanstack/hotkeys";

import type { HotkeyScope } from "../hotkeys/registry";
import { type Bindings, currentBindings, hasBinding } from "./bindings";
import type { CommandGroup, CommandId, PositionalCommandId } from "./commands.gen";
import table from "./commands.json";

export type { CommandGroup, CommandId, ModuleSlotId, PositionalCommandId } from "./commands.gen";
export { COMMAND_GROUPS } from "./commands.gen";

/** A key's place in the module list: `{ positional: "Mod+{n}" }` is ⌘1 for the first module
 *  you may use, ⌘2 for the second (Assumption 4; order support arrives in SN-13). */
export type PositionalKey = { positional: string };

/**
 * One key of a command: a keystroke ("Mod+K"), a key on one platform only (fullscreen:
 * ⌃⌘F on a Mac, F11 elsewhere), a two-step chord (`["G", "I"]`), or a positional key.
 */
export type KeySpec =
  Hotkey | { key: Hotkey; only: "mac" | "other" } | readonly [Hotkey, Hotkey] | PositionalKey;

export type CommandEntry = {
  id: CommandId;
  label: string;
  /** Settings → Keyboard's heading and the ? sheet's: General, Search and New, Go to, a module. */
  group: CommandGroup;
  scope: HotkeyScope;
  defaultKeys: readonly KeySpec[];
  /** False for keys a person can't move (Esc, ↵, ⌘, and zoom: the spec's "Fixed" keys). */
  rebindable: boolean;
  /** Fires from a text field or a Lexical editor too. */
  inInputs?: boolean;
  /** Deliberately shadows the same key in a wider scope. */
  overrides?: boolean;
  /** What the command acts on (a positional "Go to" command's module). */
  params?: { module?: string };
  /** The keys a browser build shows instead, because the browser keeps the desktop key (⌘N
   *  opens a window): display only, the defaults stay bound everywhere. */
  web?: readonly Hotkey[];
};

/** The table, in its order (the registry, Settings and the sheet keep it). */
export const COMMANDS: readonly CommandEntry[] = (table as unknown as { commands: CommandEntry[] })
  .commands;

const BY_ID = new Map(COMMANDS.map((c) => [c.id, c]));

export function command(id: CommandId): CommandEntry {
  const entry = BY_ID.get(id);
  if (!entry) throw new Error(`Unknown command ${id}`);
  return entry;
}

export function isPositionalKey(key: KeySpec): key is PositionalKey {
  return typeof key === "object" && key !== null && "positional" in key;
}

/** The "Go to" commands, in table order (the default module order). */
export const POSITIONAL_COMMANDS: readonly CommandEntry[] = COMMANDS.filter((c) =>
  c.defaultKeys.some(isPositionalKey),
);

/** `Mod+{n}` with the module's number filled in. */
export const positionalHotkey = (key: PositionalKey, n: number): Hotkey =>
  key.positional.replace("{n}", String(n)) as Hotkey;

/** The web build's module numbers inside the bar (call 14 a): ⌥1–⌥7, as the browser keeps
 *  ⌘1–⌘9 for its tabs. */
export const WEB_POSITIONAL: PositionalKey = { positional: "Alt+{n}" };

/** The Go to keys that work now, once ./effective.ts has loaded (it registers itself, as it
 *  imports this file): a person's key that took a module's number leaves it none. */
type GoToResolver = (
  modules: readonly string[],
  bindings: Bindings,
) => (id: PositionalCommandId) => readonly unknown[];
let resolveGoTo: GoToResolver | null = null;
export function setGoToResolver(f: GoToResolver): void {
  resolveGoTo = f;
}

/**
 * The key each module's "Go to" command has, given the modules you may use in tab order:
 * the Nth gets `Mod+N` (on the web build, `Alt+N`), unless the person gave the command a
 * key of their own (SN-2, AC39), which holds on both builds. A module you can't use, or
 * whose key the person took away, has none. The bar's numbers read this, so a person's
 * ⌘T for Tasks is Tasks inside the bar too.
 */
export function goToKeys(
  visibleModules: readonly string[],
  opts: { web?: boolean; bindings?: Bindings } = {},
): Map<PositionalCommandId, Hotkey> {
  const bindings = opts.bindings ?? currentBindings();
  const keysNow = resolveGoTo?.(visibleModules, bindings);
  const out = new Map<PositionalCommandId, Hotkey>();
  visibleModules.forEach((module, i) => {
    const entry = POSITIONAL_COMMANDS.find((c) => c.params?.module === module);
    const key = entry?.defaultKeys.find(isPositionalKey);
    if (!entry || !key) return;
    const id = entry.id as PositionalCommandId;
    const yours = entry.rebindable && hasBinding(bindings, id);
    if (keysNow) {
      const now = keysNow(id).find((k): k is Hotkey => typeof k === "string");
      if (now) out.set(id, opts.web && !yours ? positionalHotkey(WEB_POSITIONAL, i + 1) : now);
      return;
    }
    if (yours) {
      const own = bindings[id].find((k): k is Hotkey => typeof k === "string");
      if (own) out.set(id, own);
      return;
    }
    out.set(id, positionalHotkey(opts.web ? WEB_POSITIONAL : key, i + 1));
  });
  return out;
}

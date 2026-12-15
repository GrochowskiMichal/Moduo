// Can this key go here? (SN-2, AC38, frame #keys-settings). A reserved key is refused with
// its reason ("⌘W closes the window"); a key a fixed command holds is refused; a key
// another command would fire on is a clash, shown before anything saves, which Replace
// settles (effective.ts `takeKey`). The checks are the registry's three (registry.ts):
// the same scope, a narrower scope hiding a wider one's key without `overrides`, and a
// key that is a chord's first step, on a Mac and on Windows.

import { areHotkeysEqual, type HotkeyChord as Hotkey } from "@tanstack/hotkeys";

import {
  baseKeys,
  commandKeys,
  type KeymapLayers,
  keysCollide,
  sameKey,
  widerScopes,
} from "./effective";
import { formatKey } from "./format";
import { command, type CommandEntry, type CommandId, COMMANDS } from "./table";

export type KeyPlatform = "mac" | "other";

/** A key nobody can take, with what it does. `keys` share the reason. */
export type FixedKey = { label: string; keys: readonly Hotkey[]; does: string };

/**
 * The fixed keys (the spec's §7): Esc and ↵, the Mac's menu keys, zoom and text
 * formatting in editors. Copy and paste stay movable: Calendar's ⌘C copies an event. Settings → Keyboard lists them locked under "Fixed".
 */
const FIXED: readonly FixedKey[] = [
  { label: "Close, go back", keys: ["Escape"], does: "closes and goes back" },
  { label: "Open, confirm", keys: ["Enter"], does: "opens and confirms" },
  { label: "Move between fields", keys: ["Tab", "Shift+Tab"], does: "moves between fields" },
  { label: "Settings", keys: ["Mod+,"], does: "opens Settings" },
  { label: "Quit Moduo", keys: ["Mod+Q"], does: "quits Moduo" },
  { label: "Close the window", keys: ["Mod+W"], does: "closes the window" },
  { label: "Zoom in, out, actual size", keys: ["Mod+=", "Mod+-", "Mod+0"], does: "zooms" },
  { label: "Bold, italic, underline", keys: ["Mod+B", "Mod+I", "Mod+U"], does: "formats text" },
];

/** The Mac's own menu keys. */
const MAC_ONLY: readonly FixedKey[] = [
  { label: "Hide Moduo", keys: ["Mod+H"], does: "hides Moduo" },
  { label: "Minimise", keys: ["Mod+M"], does: "minimises the window" },
];

/** A browser keeps these before the page sees them. */
const WEB_ONLY: readonly FixedKey[] = [
  { label: "New tab", keys: ["Mod+T"], does: "opens a tab in the browser" },
  { label: "New window", keys: ["Mod+N"], does: "opens a window in the browser" },
];

/** The fixed keys on this platform, in Settings' order. */
export function fixedKeys(platform: KeyPlatform, opts: { web?: boolean } = {}): FixedKey[] {
  return [...FIXED, ...(platform === "mac" ? MAC_ONLY : []), ...(opts.web ? WEB_ONLY : [])];
}

/** Every reserved key on this platform with its reason, as the refusal reads it. */
export function reservedKeys(
  platform: KeyPlatform,
  opts: { web?: boolean } = {},
): Array<{ key: Hotkey; reason: string }> {
  const isMac = platform === "mac";
  return fixedKeys(platform, opts).flatMap((f) =>
    f.keys.map((key) => ({ key, reason: `${formatKey(key, isMac)} ${f.does}.` })),
  );
}

export type KeyConflict =
  /** Nobody can take this key. */
  | { kind: "reserved"; reason: string }
  /** A fixed command holds it. */
  | { kind: "fixed"; owner: CommandId; reason: string }
  /** Other commands would fire on it: Replace moves it. */
  | { kind: "clash"; owners: CommandId[]; reason: string };

export type ConflictContext = {
  layers: KeymapLayers;
  isMac: boolean;
  /** A browser build, which keeps ⌘T and ⌘N. */
  web?: boolean;
};

/** Keys that edit text: always, with any modifier. */
const EDITING_BASES = new Set([
  "Backspace",
  "Delete",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Enter",
  "Tab",
  "Space",
]);
/** ⌘ keys every text field uses: cut, copy, paste, undo, redo, select all. */
const EDITING_MOD_KEYS = new Set([
  "Mod+X",
  "Mod+C",
  "Mod+V",
  "Mod+Z",
  "Mod+Shift+Z",
  "Mod+Y",
  "Mod+A",
]);

/**
 * A key a text field needs: anything without ⌘ (Ctrl on Windows), an editing key, or
 * ⌘X/C/V/Z/A. A command that also works while you type (`inInputs`) can't take one, or
 * typing it in any field would run the command instead (use-app-hotkeys.ts).
 */
export function typesInFields(key: Hotkey): boolean {
  const parts = key.split("+");
  const base = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  if (EDITING_BASES.has(base) || EDITING_MOD_KEYS.has(key)) return true;
  if (/^F\d{1,2}$/.test(base) || base === "Escape") return false;
  // Without ⌘ (Ctrl on Windows) a key types: ⇧ and ⌥ give other characters on a Mac, and
  // the Mac's ⌃ keys move the caret (⌃A, ⌃E, ⌃K).
  return !mods.includes("Mod") && !mods.includes("Meta");
}

/**
 * Whether `narrow` declares it shadows a wider scope's `key`: `overrides`
 * covers its own default (or preset) keys only, so a key moved onto it (an arrow rebound
 * to ⌘K) still reports the wider command it would hide.
 */
const overridesWith = (narrow: CommandEntry, key: Hotkey, layers: KeymapLayers) =>
  narrow.overrides === true && baseKeys(narrow, layers).some((k) => sameKey(k, key));

/** Whether two commands holding one key would both claim it (registry.ts's checks). */
function wouldClash(a: CommandEntry, b: CommandEntry, key: Hotkey, layers: KeymapLayers): boolean {
  if (a.scope === b.scope) return true;
  if (widerScopes(a.scope).includes(b.scope)) return !overridesWith(a, key, layers);
  if (widerScopes(b.scope).includes(a.scope)) return !overridesWith(b, key, layers);
  return false;
}

/** The other owners Replace also takes the key from. */
const more = (n: number) => (n === 0 ? "" : n === 1 ? " and 1 more" : ` and ${n} more`);

/** "opens" for the commands that open something, else "runs". */
const verb = (entry: CommandEntry) =>
  entry.group === "Go to" || entry.group === "Search and New" ? "opens" : "runs";

/** Where a module's command works, when it isn't the whole app. */
const where = (entry: CommandEntry) =>
  entry.group === "General" || entry.group === "Search and New" || entry.group === "Go to"
    ? ""
    : ` in ${entry.group}`;

/**
 * Why `key` can't simply go to `id`, or null when it's free (or already the command's).
 * Reserved keys come first, then a fixed command's, then the commands it would clash with.
 */
export function conflictsFor(id: CommandId, key: Hotkey, ctx: ConflictContext): KeyConflict | null {
  const platform: KeyPlatform = ctx.isMac ? "mac" : "other";
  const reserved = reservedKeys(platform, { web: ctx.web }).find((r) =>
    areHotkeysEqual(r.key, key, ctx.isMac ? "mac" : "windows"),
  );
  if (reserved) return { kind: "reserved", reason: reserved.reason };
  const me = command(id);
  const keyText = formatKey(key, ctx.isMac);
  // Its own preset or default key stays allowed (Chat's ⌥↑ is one on purpose).
  const ownBase = baseKeys(me, ctx.layers).some((k) => sameKey(k, key));
  if (me.inInputs && !ownBase && typesInFields(key))
    return {
      kind: "reserved",
      reason: `${keyText} is for typing, and “${me.label}” also works in text fields.`,
    };
  const owners = COMMANDS.filter(
    (other) =>
      other.id !== id &&
      wouldClash(me, other, key, ctx.layers) &&
      commandKeys(other.id, ctx.layers).some((k) => keysCollide(k, key)),
  );
  const fixed = owners.find((o) => !o.rebindable);
  if (fixed)
    return {
      kind: "fixed",
      owner: fixed.id,
      reason: `${keyText} ${verb(fixed)} “${fixed.label}”${where(fixed)}, which can't change.`,
    };
  if (owners.length === 0) return null;
  const first = owners[0];
  return {
    kind: "clash",
    owners: owners.map((o) => o.id),
    reason: `${keyText} already ${verb(first)} “${first.label}”${where(first)}${more(owners.length - 1)}.`,
  };
}

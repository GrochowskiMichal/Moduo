// A person's own keys (SN-2, specs/search-and-new.md Assumption 2): only the commands they
// changed, by command id (`go.tasks`, never a module slot), each with its whole key list
// (`[]` = no key). Stored in the synced Preferences domain as
// `user_preferences.preferences.keymap = { version: 1, bindings }` and mirrored to this
// computer by the Preferences store; Moduo Native reads the same shape (SN-N1).
//
// A leaf module: the key table (./table.ts) reads the current bindings from here for the
// bar's module numbers (`goToKeys`), so it imports nothing at runtime.

import type { HotkeyChord as Hotkey } from "@tanstack/hotkeys";

/** One stored key: a keystroke ("Mod+T"), or a two-step chord. */
export type StoredKey = Hotkey | readonly [Hotkey, Hotkey];

/** Command id to its keys. Ids this build doesn't know are kept (a newer app wrote them). */
export type Bindings = Readonly<Record<string, readonly StoredKey[]>>;

export type KeymapPrefs = { version: 1; bindings: Bindings };

export const EMPTY_KEYMAP: KeymapPrefs = { version: 1, bindings: {} };

const MAX_COMMANDS = 400;
const MAX_KEYS = 9;
const MAX_KEY_LENGTH = 48;

const isKeyString = (v: unknown): v is Hotkey =>
  typeof v === "string" && v.length > 0 && v.length <= MAX_KEY_LENGTH;

function storedKey(v: unknown): StoredKey | null {
  if (isKeyString(v)) return v;
  if (Array.isArray(v) && v.length === 2 && isKeyString(v[0]) && isKeyString(v[1]))
    return [v[0], v[1]];
  return null;
}

/**
 * The stored keymap, cleaned entry by entry: a malformed key list is dropped on its own,
 * never the whole keymap; unknown command ids are kept.
 */
export function sanitizeKeymap(raw: unknown): KeymapPrefs {
  const source = bindingsSource(raw);
  if (!source) return EMPTY_KEYMAP;
  const bindings: Record<string, StoredKey[]> = {};
  let n = 0;
  for (const [id, value] of Object.entries(source)) {
    if (n >= MAX_COMMANDS) break;
    const keys = keyList(id, value);
    if (!keys) continue;
    bindings[id] = keys;
    n += 1;
  }
  return n === 0 ? EMPTY_KEYMAP : { version: 1, bindings };
}

/** The stored bindings record, or null when there's none this build can read. */
function bindingsSource(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  // A newer format this build can't read: leave the keys at the preset's.
  if ((raw as { version?: unknown }).version !== 1) return null;
  const source = (raw as { bindings?: unknown }).bindings;
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  return source as Record<string, unknown>;
}

/** One command's stored keys, or null when the entry is malformed (dropped on its own). */
function keyList(id: string, value: unknown): StoredKey[] | null {
  if (!id || id.length > 64 || id === "__proto__") return null;
  if (!Array.isArray(value) || value.length > MAX_KEYS) return null;
  const keys = value.map(storedKey);
  return keys.some((k) => k === null) ? null : (keys as StoredKey[]);
}

// The bindings in use on this computer: PreferencesSync (main.tsx) sets them from the
// synced preference; Settings → Keyboard writes the preference.
let current: Bindings = EMPTY_KEYMAP.bindings;
const subs = new Set<() => void>();

export const currentBindings = (): Bindings => current;

export function setBindings(next: Bindings): void {
  // A re-read preference is a new object with the same keys: nothing to rebind then.
  if (next === current || JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  for (const f of subs) f();
}

export function subscribeBindings(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}

export const hasBinding = (bindings: Bindings, id: string): boolean => Object.hasOwn(bindings, id);

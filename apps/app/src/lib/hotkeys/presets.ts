// The keyboard presets' keys (MV4-12b, specs/mail-v4.md §14, AC63; the maps and their
// sources are in the spec's Assumptions, decision 24). Its own chunk: ./preset.ts loads
// it only once a person picks a preset other than Moduo; Settings → Keyboard and Mail's
// `?` sheet import it in their own lazy chunks.
//
// A preset lists only the bindings it moves, each with its whole key list; every other
// binding keeps Moduo's keys (registry.ts). Rules: a key from the other app only where
// its own documentation names one; never one key for two actions in one scope, never
// the first key of a `g` chord, never a key a wider scope owns (presets.test.ts runs the
// registry's three checks on every preset, on a Mac and on Windows).

import type { KeyMap } from "./preset";
import { type HotkeyDef, type HotkeyId, type HotkeyKey, HOTKEYS } from "./registry";

export const KEY_PRESETS = [
  { id: "moduo", name: "Moduo" },
  { id: "superhuman", name: "Superhuman / Gmail" },
  { id: "spark", name: "Spark" },
  { id: "apple", name: "Apple Mail" },
] as const;

export type KeyPresetId = (typeof KEY_PRESETS)[number]["id"];

type PresetMap = Partial<Record<HotkeyId, readonly HotkeyKey[]>>;

// Superhuman and Gmail: E Done, J/K, R A F, C, X, Z, # and / are already Moduo's keys.
const SUPERHUMAN: PresetMap = {
  // Superhuman's H, "Remind me" (Gmail's b would meet Block in New senders).
  "email.snooze": ["H"],
  // Gmail's s stars a conversation: Pin is Moduo's star.
  "email.pin": ["S"],
  // Gmail's v, "Move to".
  "email.move": ["V"],
  // Gmail's ⇧U marks unread; u stays as Moduo's (Superhuman's own key unconfirmed).
  "email.unread": ["U", "Shift+U"],
};

// Spark's own "Spark Desktop" set (Settings → Shortcuts).
const SPARK: PresetMap = {
  "email.reply": ["Shift+R"],
  "email.reply-all": ["R"],
  "email.pin": ["D"],
  // → and ← open the next and previous email; ↓ and ↑ still walk the list.
  "email.next": ["ArrowRight", "ArrowDown"],
  "email.prev": ["ArrowLeft", "ArrowUp"],
  "email.move": ["Mod+Shift+M"],
  "email.search": ["Mod+F"],
  "email.go-inbox": [["G", "I"], "Mod+Shift+1"],
  // Spark's Set aside is G, the first key of every g chord: ⇧S stays.
  // Other modules: search and next / previous follow.
  "tasks.search": ["Mod+F"],
  "calendar.find-task": ["Mod+F"],
  "task-page.next": ["ArrowRight", "ArrowDown"],
  "task-page.prev": ["ArrowLeft", "ArrowUp"],
};

// Apple Mail's menu keys. ⌃⌘ exists only on a Mac: Windows keeps Moduo's key there.
const APPLE: PresetMap = {
  "email.compose": ["Mod+N"],
  "email.reply": ["Mod+R"],
  "email.reply-all": ["Mod+Shift+R"],
  "email.forward": ["Mod+Shift+F"],
  "email.archive": [
    { key: "Control+Meta+A", only: "mac" },
    { key: "E", only: "other" },
  ],
  // "Move to predicted mailbox", the nearest to Move.
  "email.move": [
    { key: "Control+Meta+M", only: "mac" },
    { key: "M", only: "other" },
  ],
  "email.unread": ["Mod+Shift+U"],
  "email.undo": ["Mod+Z"],
};

const MAPS: Record<string, PresetMap> = { superhuman: SUPERHUMAN, spark: SPARK, apple: APPLE };

/** A preset's moved keys, or null for Moduo and any id this build doesn't know. */
export function presetMap(id: string): KeyMap | null {
  return Object.hasOwn(MAPS, id) ? MAPS[id] : null;
}

/** A known preset id, else Moduo. */
export function keyPresetId(id: string): KeyPresetId {
  return KEY_PRESETS.some((p) => p.id === id) ? (id as KeyPresetId) : "moduo";
}

export const keyPresetName = (id: string): string =>
  KEY_PRESETS.find((p) => p.id === keyPresetId(id))?.name ?? "Moduo";

/** A binding as a preset has it. */
export function presetDef(id: HotkeyId, preset: string): HotkeyDef {
  const def: HotkeyDef = HOTKEYS[id];
  const keys = presetMap(preset)?.[id];
  return keys ? { ...def, keys } : def;
}

/** The whole registry as a preset has it (for the collision checks). */
export function presetRegistry(preset: string): Record<string, HotkeyDef> {
  return Object.fromEntries(
    (Object.keys(HOTKEYS) as HotkeyId[]).map((id) => [id, presetDef(id, preset)]),
  );
}

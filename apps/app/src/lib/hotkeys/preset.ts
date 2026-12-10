// Keyboard presets (MV4-12b, specs/mail-v4.md §14, AC63): a preset moves some bindings
// to another app's keys, for every module. Moduo is the registry as written; any other
// preset's keys load from ./presets.ts (its own chunk) after first paint, and
// `useAppHotkeys` reads them through `useKeyMap`, so a mounted page rebinds at once.

import { useSyncExternalStore } from "react";

import type { HotkeyKey } from "./registry";

/** A preset's keys for the bindings it moves (registry id to keys); the rest keep Moduo's. */
export type KeyMap = Readonly<Partial<Record<string, readonly HotkeyKey[]>>>;

let map: KeyMap | null = null;
let wanted = "moduo";
const subs = new Set<() => void>();

export const activeKeyMap = (): KeyMap | null => map;

export function setKeyMap(next: KeyMap | null): void {
  map = next;
  for (const f of subs) f();
}

function subscribe(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}

export const useKeyMap = () => useSyncExternalStore(subscribe, activeKeyMap, activeKeyMap);

/** Turns a preset on: Moduo at once, another once its keys have loaded (an unknown id is Moduo). */
export function applyKeyPreset(id: string): void {
  wanted = id;
  if (id === "moduo") return setKeyMap(null);
  void import("./presets").then((m) => {
    if (wanted === id) setKeyMap(m.presetMap(id));
  });
}

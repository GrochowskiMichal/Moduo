// The keymap in use on this computer (SN-2, Assumption 3): the preset's moved keys, the
// person's own (./bindings.ts) and the module list the ⌘ numbers follow, combined by
// ./effective.ts. `useAppHotkeys` and `liveDef` read the result through
// lib/hotkeys/preset.ts, so a mounted page rebinds the moment a key changes.
//
// PreferencesSync (main.tsx) turns the preset on and hands over the bindings; the top
// bar's module tabs (components/app/module-tabs.tsx) hand over the module list.

import { useSyncExternalStore } from "react";

import { currentBindings, setBindings, subscribeBindings } from "./bindings";
import { activeKeyMapFor, type KeyMap, type KeymapLayers } from "./effective";

let preset: KeyMap | null = null;
let wanted = "moduo";
let modules: readonly string[] | null = null;
let layers: KeymapLayers = { preset, bindings: currentBindings(), modules };
let active: KeyMap | null = null;
const subs = new Set<() => void>();

function recompute() {
  layers = { preset, bindings: currentBindings(), modules };
  active = activeKeyMapFor(layers);
  for (const f of subs) f();
}

subscribeBindings(recompute);

/** The layers in use now (Settings' clash checks and "yours" marks read these). */
export const currentLayers = (): KeymapLayers => layers;

/** The registry's bindings that differ from the table's now, or null when none do. */
export const activeKeyMap = (): KeyMap | null => active;

function subscribe(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}

export const useKeyMap = () => useSyncExternalStore(subscribe, activeKeyMap, activeKeyMap);
export const useKeymapLayers = () => useSyncExternalStore(subscribe, currentLayers, currentLayers);

/** Sets the preset layer directly (tests, and once a preset's keys have loaded). */
export function setPresetLayer(next: KeyMap | null): void {
  preset = next;
  recompute();
}

/** Turns a preset on: Moduo at once, another once its keys have loaded (an unknown id is
 *  Moduo). The presets live in their own chunk (lib/hotkeys/presets.ts). */
export function applyKeyPreset(id: string): void {
  wanted = id;
  if (id === "moduo") return setPresetLayer(null);
  void import("../hotkeys/presets").then((m) => {
    if (wanted === id) setPresetLayer(m.presetMap(id));
  });
}

/** The modules the person may use, in tab order: the ⌘ numbers and their own Go to keys
 *  follow it. */
export function setKeymapModules(next: readonly string[]): void {
  if (modules && modules.length === next.length && modules.every((m, i) => m === next[i])) return;
  modules = [...next];
  recompute();
}

/** Back to nothing: no preset, no own keys, no module list (tests). */
export function resetKeymapForTest(): void {
  preset = null;
  wanted = "moduo";
  modules = null;
  setBindings({});
  recompute();
}

export { setBindings };

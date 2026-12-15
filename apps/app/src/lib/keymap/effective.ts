// The keys that work now (SN-2, specs/search-and-new.md Assumption 3): three layers, each
// over the one before it. The table's defaults (./commands.json), the keyboard preset's
// moved keys (lib/hotkeys/presets.ts, MV4-12b), then the person's own bindings
// (./bindings.ts). A "Go to" command's default is its place in the person's module list
// (Assumption 4); their own key for it replaces the number, so ⌘T for Tasks leaves ⌘3 free.
//
// Pure functions over the layers: ./layers.ts keeps the layers in use and hands the result
// to the hotkey registry's readers (`useAppHotkeys`, `liveDef`).

import { areHotkeysEqual, type HotkeyChord as Hotkey } from "@tanstack/hotkeys";

import {
  type HotkeyBinding,
  type HotkeyId,
  type HotkeyKey,
  HOTKEYS,
  type HotkeyScope,
  isSequenceKey,
  SCOPE_PARENT,
} from "../hotkeys/registry";
import { type Bindings, hasBinding, type StoredKey } from "./bindings";
import {
  command,
  type CommandEntry,
  type CommandId,
  COMMANDS,
  isPositionalKey,
  type ModuleSlotId,
  POSITIONAL_COMMANDS,
  positionalHotkey,
  setGoToResolver,
} from "./table";

/** Keys that differ from the registry's, by binding id (a command, or a module slot). */
export type KeyMap = Readonly<Partial<Record<string, readonly HotkeyKey[]>>>;

export type KeymapLayers = {
  /** The preset's moved keys, or null for Moduo's. */
  preset: KeyMap | null;
  /** The person's own keys, by command id. */
  bindings: Bindings;
  /** The modules the person may use, in tab order; null until the top bar has said. */
  modules: readonly string[] | null;
};

/** Every module, in the table's order: the module list until the top bar gives one. */
export const TABLE_MODULES: readonly string[] = POSITIONAL_COMMANDS.map(
  (c) => c.params?.module ?? "",
);

const SLOTS = POSITIONAL_COMMANDS.length;

/** The person changed this command's keys (the "yours" mark). Fixed commands never are. */
export function isYours(id: CommandId, bindings: Bindings): boolean {
  return command(id).rebindable && hasBinding(bindings, id);
}

/** A command's keys before the person's change: the preset's, else the table's; a "Go to"
 *  command's is its module's number, or none for a module the person can't use. */
export function baseKeys(entry: CommandEntry, layers: KeymapLayers): readonly HotkeyKey[] {
  const positional = entry.defaultKeys.find(isPositionalKey);
  if (positional) {
    const at = (layers.modules ?? TABLE_MODULES).indexOf(entry.params?.module ?? "");
    return at >= 0 && at < SLOTS ? [positionalHotkey(positional, at + 1)] : [];
  }
  return layers.preset?.[entry.id] ?? (entry.defaultKeys as readonly HotkeyKey[]);
}

const PLATFORMS = [
  { isMac: true, platform: "mac" },
  { isMac: false, platform: "windows" },
] as const;

/** What a key listens for on one platform, or null where it doesn't exist. */
export function bindingOn(key: HotkeyKey, isMac: boolean): HotkeyBinding | null {
  if (typeof key === "string" || isSequenceKey(key)) return key;
  return (key.only === "mac") === isMac ? key.key : null;
}

const stepsEqual = (a: Hotkey, b: Hotkey, platform: "mac" | "windows") =>
  areHotkeysEqual(a, b, platform);

/** Two keys fire together on one platform: the same key, or a plain key that is a chord's
 *  first step (both act on the first press). */
function collideOn(a: HotkeyKey, b: HotkeyKey, isMac: boolean): boolean {
  const ka = bindingOn(a, isMac);
  const kb = bindingOn(b, isMac);
  if (!ka || !kb) return false;
  const platform = isMac ? "mac" : "windows";
  const first = (k: HotkeyBinding) => (isSequenceKey(k) ? k[0] : k);
  if (isSequenceKey(ka) && isSequenceKey(kb))
    return stepsEqual(ka[0], kb[0], platform) && stepsEqual(ka[1], kb[1], platform);
  return stepsEqual(first(ka), first(kb), platform);
}

/** Two keys collide on either platform. */
export function keysCollide(a: HotkeyKey, b: HotkeyKey): boolean {
  return PLATFORMS.some(({ isMac }) => collideOn(a, b, isMac));
}

/** Two keys are the same key (not merely a chord's first step). */
export function sameKey(a: HotkeyKey, b: HotkeyKey): boolean {
  return PLATFORMS.every(({ isMac }) => {
    const ka = bindingOn(a, isMac);
    const kb = bindingOn(b, isMac);
    if (!ka || !kb) return ka === kb;
    if (isSequenceKey(ka) !== isSequenceKey(kb)) return false;
    return isSequenceKey(ka) && isSequenceKey(kb)
      ? collideOn(ka, kb, isMac)
      : areHotkeysEqual(ka as Hotkey, kb as Hotkey, isMac ? "mac" : "windows");
  });
}

const sameList = (a: readonly HotkeyKey[], b: readonly HotkeyKey[]) =>
  a.length === b.length && a.every((k, i) => sameKey(k, b[i]));

let cache: { layers: KeymapLayers; out: ReadonlyMap<CommandId, readonly HotkeyKey[]> } | null =
  null;

const sameLayers = (a: KeymapLayers, b: KeymapLayers) =>
  a.preset === b.preset && a.bindings === b.bindings && a.modules === b.modules;

/**
 * Every command's keys now. A key the person gave a command is theirs: another command
 * in the same scope that would fire on it (the preset's, a default) loses it, so switching
 * preset after a change never makes one key run two things.
 */
export function effectiveKeymap(
  layers: KeymapLayers,
): ReadonlyMap<CommandId, readonly HotkeyKey[]> {
  if (cache && sameLayers(cache.layers, layers)) return cache.out;
  const out = new Map<CommandId, readonly HotkeyKey[]>();
  const mine: CommandEntry[] = [];
  for (const entry of COMMANDS) {
    const yours = isYours(entry.id, layers.bindings);
    if (yours) mine.push(entry);
    out.set(
      entry.id,
      yours ? (layers.bindings[entry.id] as readonly HotkeyKey[]) : baseKeys(entry, layers),
    );
  }
  if (mine.length > 0) yieldTakenKeys(out, mine);
  cache = { layers, out };
  return out;
}

/** Drops from every other command, in the same scope, a key one of `mine` now holds. */
function yieldTakenKeys(out: Map<CommandId, readonly HotkeyKey[]>, mine: readonly CommandEntry[]) {
  const takenIn = (scope: string, k: HotkeyKey) =>
    mine.some((m) => m.scope === scope && (out.get(m.id) ?? []).some((mk) => keysCollide(mk, k)));
  for (const entry of COMMANDS) {
    if (mine.includes(entry)) continue;
    const keys = out.get(entry.id) ?? [];
    const kept = keys.filter((k) => !takenIn(entry.scope, k));
    if (kept.length !== keys.length) out.set(entry.id, kept);
  }
}

/** The keys a command has now. */
export function commandKeys(id: CommandId, layers: KeymapLayers): readonly HotkeyKey[] {
  return effectiveKeymap(layers).get(id) ?? [];
}

const slotId = (n: number) => `module-${n}` as ModuleSlotId;

/**
 * The registry's bindings whose keys differ from the table's, for `useAppHotkeys` and
 * `liveDef`: null when nothing does. A module slot (`module-3`, ⌘3) takes the keys of the
 * module in that place, once the top bar has given the module list.
 */
export function activeKeyMapFor(layers: KeymapLayers): KeyMap | null {
  const keys = effectiveKeymap(layers);
  const out: Record<string, readonly HotkeyKey[]> = {};
  for (const entry of COMMANDS) {
    if (entry.defaultKeys.some(isPositionalKey)) continue;
    const now = keys.get(entry.id);
    if (now && now !== HOTKEYS[entry.id as HotkeyId].keys) out[entry.id] = now;
  }
  if (layers.modules) Object.assign(out, slotOverrides(layers.modules, keys));
  return Object.keys(out).length > 0 ? out : null;
}

/** Each ⌘ slot takes the Go to keys of the module in its place; a slot with none, no key. */
function slotOverrides(
  modules: readonly string[],
  keys: ReadonlyMap<CommandId, readonly HotkeyKey[]>,
): Record<string, readonly HotkeyKey[]> {
  const out: Record<string, readonly HotkeyKey[]> = {};
  for (let n = 1; n <= SLOTS; n += 1) {
    const go = POSITIONAL_COMMANDS.find((c) => c.params?.module === modules[n - 1]);
    const now = go ? (keys.get(go.id) ?? []) : [];
    if (!sameList(now, HOTKEYS[slotId(n)].keys)) out[slotId(n)] = now;
  }
  return out;
}

/** How many commands the person changed (the ? sheet's "1 key changed"). */
export function changedCount(bindings: Bindings): number {
  return COMMANDS.filter((c) => isYours(c.id, bindings)).length;
}

// ── Changing keys ───────────────────────────────────────────────────────────

/** The bindings with one command's keys set; keys equal to its base drop the change. */
export function setBinding(
  bindings: Bindings,
  id: CommandId,
  keys: readonly StoredKey[],
  layers: KeymapLayers,
): Bindings {
  const entry = command(id);
  if (!entry.rebindable) return bindings;
  const { [id]: _old, ...rest } = bindings;
  return sameList(keys as readonly HotkeyKey[], baseKeys(entry, layers))
    ? rest
    : { ...rest, [id]: keys };
}

/** The bindings with one command, or every command ("all"), back on its preset's keys.
 *  Ids this build doesn't know stay (a newer app wrote them). */
export function resetBinding(bindings: Bindings, id: CommandId | "all"): Bindings {
  if (id !== "all") {
    if (!hasBinding(bindings, id)) return bindings;
    const { [id]: _gone, ...rest } = bindings;
    return rest;
  }
  return Object.fromEntries(
    Object.entries(bindings).filter(([key]) => !COMMANDS.some((c) => c.id === key)),
  );
}

/** "Replace": the key moves to `id` and each owner keeps its other keys (or has none). */
export function takeKey(
  bindings: Bindings,
  id: CommandId,
  key: Hotkey,
  owners: readonly CommandId[],
  layers: KeymapLayers,
): Bindings {
  let next = bindings;
  for (const owner of owners) {
    const rest = commandKeys(owner, layers).filter((k) => !keysCollide(k, key));
    next = setBinding(next, owner, rest as readonly StoredKey[], { ...layers, bindings: next });
  }
  return setBinding(next, id, [key], { ...layers, bindings: next });
}

/** The scopes around a scope, nearest first (`task-page` → tasks → global). */
export function widerScopes(scope: HotkeyScope): HotkeyScope[] {
  const out: HotkeyScope[] = [];
  let at = scope;
  while (at !== "global") {
    at = SCOPE_PARENT[at];
    out.push(at);
  }
  return out;
}

// The bar's and the ? sheet's Go to numbers (table.ts `goToKeys`) follow the keys that work.
setGoToResolver((modules, bindings) => {
  const keys = effectiveKeymap({ preset: null, bindings, modules });
  return (id) => keys.get(id) ?? [];
});

// The app's keyboard shortcuts, typed (TS-6, specs/tanstack-spine.md). Every key the app
// binds on the document is an entry in the one key table (lib/keymap/commands.json, SN-1),
// with the scope it lives in; `HOTKEYS` below is that table's view;
// components bind them through `useAppHotkeys` (./use-app-hotkeys.ts). The tests in
// registry.test.ts fail on a duplicate binding inside one scope and on a narrower
// scope that shadows a wider one's key without saying so (`overrides`).
//
// Keys that stay outside this list on purpose: element-local `onKeyDown` handlers
// on a focused widget (the Tasks list's j/k, menus, pickers), Lexical editor
// commands, and transient listeners that live only during a gesture (drags, the
// timeline canvas). They own the focused element, so no scope has to win for them.
import { areHotkeysEqual, type HotkeyChord as Hotkey } from "@tanstack/hotkeys";

import {
  type CommandId,
  COMMANDS,
  isPositionalKey,
  type ModuleSlotId,
  type PositionalCommandId,
  positionalHotkey,
} from "../keymap/table";

/** How long the second key of a chord (`g` then `i`) may take (specs/mail-v3.md decision 15). */
export const CHORD_TIMEOUT_MS = 1000;

/** A route's scope: active while its page is mounted. */
export type RouteScope = "tasks" | "chat" | "notes" | "calendar" | "contacts" | "home" | "email";

/** A surface inside a route (a full-page view that replaces the list). */
export type SurfaceScope = "task-page" | "focus" | "catchup" | "home-tile" | "home-edit";

/**
 * Where a binding fires. `global` is always on; a route scope while its page is
 * mounted; a surface, `panel` (the right panel) and `modal` (capture, dialogs)
 * while mounted and enabled. When two active scopes bind the same key, the
 * narrower (nested, else the most recently opened) one wins, so a page beats a
 * global key by scope, never by listener order.
 */
export type HotkeyScope = "global" | RouteScope | SurfaceScope | "panel" | "modal";

/** The scopes a surface sits inside, for the shadowing rule. */
export const SCOPE_PARENT: Record<Exclude<HotkeyScope, "global">, HotkeyScope> = {
  tasks: "global",
  chat: "global",
  notes: "global",
  calendar: "global",
  contacts: "global",
  home: "global",
  email: "global",
  "task-page": "tasks",
  focus: "tasks",
  catchup: "chat",
  // Home's focused widget (HW-4): its keys at rest, and in edit mode. Never both at once.
  "home-tile": "home",
  "home-edit": "home",
  panel: "global",
  modal: "global",
};

/** Two keys pressed one after the other within `CHORD_TIMEOUT_MS` (`g` then `i`). A slow
 *  second key, or any key that isn't the second step, drops the chord and acts normally. */
export type HotkeySequenceKey = readonly [Hotkey, Hotkey];

/** A key, one that exists only on one platform (fullscreen: ⌃⌘F on a Mac, F11
 *  elsewhere), or a two-step chord written as a nested pair (`[["G", "I"]]`). */
export type HotkeyKey = Hotkey | { key: Hotkey; only: "mac" | "other" } | HotkeySequenceKey;

/** What a binding listens for on one platform: one key, or a chord's two steps. */
export type HotkeyBinding = Hotkey | HotkeySequenceKey;

export function isSequenceKey(key: HotkeyBinding | HotkeyKey): key is HotkeySequenceKey {
  return Array.isArray(key);
}

export type HotkeyDef = {
  scope: HotkeyScope;
  label: string;
  keys: readonly HotkeyKey[];
  /** Fires from a text field or a Lexical editor too. Off by default. */
  inInputs?: boolean;
  /** Deliberately shadows the same key in a wider scope (email's `?` over the sheet). */
  overrides?: boolean;
};

/**
 * Every document-level binding, as a view of the key table (lib/keymap/commands.json,
 * SN-1): the table's entries in its order, each "Go to" command's positional key
 * expanded into a module slot (`module-1` = ⌘1, the first module you may use).
 * Built once, so a binding is the same object wherever it's read. These are the table's
 * keys: to show or match the keys in use, read `liveDef`, `shortcutLabel` or `commandKeys`,
 * which add the preset and the person's own keys (SN-2).
 */
export const HOTKEYS: Readonly<Record<HotkeyId, HotkeyDef>> = buildHotkeys();

function buildHotkeys(): Record<HotkeyId, HotkeyDef> {
  const out: Record<string, HotkeyDef> = {};
  let slot = 0;
  for (const entry of COMMANDS) {
    const positional = entry.defaultKeys.find(isPositionalKey);
    if (positional) {
      slot += 1;
      out[`module-${slot}`] = {
        scope: entry.scope,
        label: `Module ${slot}`,
        keys: [positionalHotkey(positional, slot)],
      };
      continue;
    }
    const def: HotkeyDef = {
      scope: entry.scope,
      label: entry.label,
      keys: entry.defaultKeys as readonly HotkeyKey[],
    };
    if (entry.inInputs) def.inInputs = true;
    if (entry.overrides) def.overrides = true;
    out[entry.id] = def;
  }
  return out as Record<HotkeyId, HotkeyDef>;
}

/** A binding: a table command, or the module slot a "Go to" command expands into. */
export type HotkeyId = Exclude<CommandId, PositionalCommandId> | ModuleSlotId;

export type HotkeyRegistry = Readonly<Record<string, HotkeyDef>>;

/** The keys a binding has on this platform (a chord stays one entry, its two steps). */
export function keysFor(def: HotkeyDef, isMac: boolean): HotkeyBinding[] {
  const out: HotkeyBinding[] = [];
  for (const k of def.keys) {
    if (typeof k === "string" || isSequenceKey(k)) out.push(k);
    else if ((k.only === "mac") === isMac) out.push(k.key);
  }
  return out;
}

const bindingName = (k: HotkeyBinding) => (isSequenceKey(k) ? k.join(" ") : k);

const PLATFORMS = [
  { isMac: true, platform: "mac" },
  { isMac: false, platform: "windows" },
] as const;

function shareAKey(a: HotkeyDef, b: HotkeyDef): string | null {
  for (const { isMac, platform } of PLATFORMS) {
    for (const ka of keysFor(a, isMac)) {
      for (const kb of keysFor(b, isMac)) {
        if (areHotkeysEqual(ka, kb, platform)) return bindingName(ka);
      }
    }
  }
  return null;
}

/** Two bindings in one scope on the same key (on either platform). */
export function findDuplicateBindings(registry: HotkeyRegistry): string[] {
  const ids = Object.keys(registry);
  const problems: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = registry[ids[i]];
      const b = registry[ids[j]];
      if (a.scope !== b.scope) continue;
      const key = shareAKey(a, b);
      if (key) problems.push(`${ids[i]} and ${ids[j]} both bind ${key} in "${a.scope}"`);
    }
    // One binding listing the same key twice would fire its handler twice.
    const own = registry[ids[i]];
    for (const { isMac, platform } of PLATFORMS) {
      const keys = keysFor(own, isMac);
      keys.forEach((k, n) => {
        if (keys.slice(n + 1).some((other) => areHotkeysEqual(k, other, platform))) {
          problems.push(`${ids[i]} lists ${bindingName(k)} twice`);
        }
      });
    }
  }
  return [...new Set(problems)];
}

function ancestors(scope: HotkeyScope): HotkeyScope[] {
  const out: HotkeyScope[] = [];
  let current: HotkeyScope = scope;
  while (current !== "global") {
    current = SCOPE_PARENT[current];
    out.push(current);
  }
  return out;
}

/** A binding that hides a wider scope's key without `overrides: true`. */
export function findUndeclaredShadows(registry: HotkeyRegistry): string[] {
  const problems: string[] = [];
  for (const [id, def] of Object.entries(registry)) {
    if (def.scope === "global" || def.overrides) continue;
    const wider = new Set(ancestors(def.scope));
    for (const [otherId, other] of Object.entries(registry)) {
      if (!wider.has(other.scope)) continue;
      const key = shareAKey(def, other);
      if (key) problems.push(`${id} shadows ${otherId} on ${key} without overrides: true`);
    }
  }
  return problems;
}

/** The plain (single) keys a binding has on one platform. */
function plainKeys(def: HotkeyDef, isMac: boolean): Hotkey[] {
  return keysFor(def, isMac).filter((k): k is Hotkey => !isSequenceKey(k));
}

/** The chords a binding has on one platform. */
function chordKeys(def: HotkeyDef, isMac: boolean): HotkeySequenceKey[] {
  return keysFor(def, isMac).filter(isSequenceKey);
}

/**
 * A chord whose first key is also a plain key in its scope: both would fire on
 * the first press (the second step is the chord's, the first is not).
 */
export function findChordPrefixClashes(registry: HotkeyRegistry): string[] {
  const problems: string[] = [];
  const entries = Object.entries(registry);
  for (const [id, def] of entries) {
    for (const { isMac, platform } of PLATFORMS) {
      const sameScope = entries.filter(([, other]) => other.scope === def.scope);
      for (const [first] of chordKeys(def, isMac)) {
        const clash = sameScope.filter(([, other]) =>
          plainKeys(other, isMac).some((k) => areHotkeysEqual(k, first, platform)),
        );
        for (const [otherId] of clash)
          problems.push(`${id} starts with ${first}, which ${otherId} binds in "${def.scope}"`);
      }
    }
  }
  return [...new Set(problems)];
}

// The bottom bar's modes (tasks-v3 82b; built for the Inbox's triage in
// TV-U15, and the pattern TV-U12's multi-select row and other modules' modes
// reuse). While a mode is on, the bar's centre shows that mode's few
// most-used actions, each with its key, then More ▾ for the rest (the cap is
// six), with Live's capsules compact beside it. One mode at a time: the page
// that owns it sets it while it applies and clears it when it doesn't.

import { useEffect, useSyncExternalStore } from "react";

import {
  itemAction,
  type ItemActionDef,
  type ItemActionId,
  itemActionKeyLabel,
  itemActionName,
  type ItemActionSurface,
  type ItemKind,
} from "../../lib/actions/item-actions";
import { isMacPlatform } from "../../lib/hotkeys/use-app-hotkeys";

export type BottomBarAction = {
  id: string;
  label: string;
  /** Its key, shown after the label ("1", "H", "Space"). */
  keyHint?: string;
  run: () => void;
  disabled?: boolean;
  /** The mode's main action, drawn filled (Mail's Done, specs/mail-v4.md #selected). */
  primary?: boolean;
};

export type BottomBarMode = {
  /** Who set it: only its owner clears it. */
  id: string;
  /** The toolbar's name for screen readers ("Triage"). */
  label: string;
  /** The actions, most used first; past six they go behind More ▾. */
  actions: readonly BottomBarAction[];
  /** Quiet words after the actions ("4 selected, Esc clears"). */
  note?: string;
  /** Words before the actions ("3 selected"), in the foreground. */
  lead?: string;
  /** The actions behind More ▾, named by the page (else past the cap of `actions`). */
  more?: readonly BottomBarAction[];
  /** Quiet words between More ▾ and `end` (Mail's Set aside: "1 of 3"). */
  status?: string;
  /** Actions after More ▾ ("Clear Esc"). */
  end?: readonly BottomBarAction[];
};

/** Where a mode row's action is named from and how it shows (see `itemActionRow`). */
export type ItemActionRowOpts = {
  /** The row's own id for it (defaults to the action's). */
  id?: string;
  /** "row": the row acts on several selected items. */
  on?: ItemActionSurface;
  /** The item's state, when the name follows it (`states`). */
  state?: string | null;
  disabled?: boolean;
  primary?: boolean;
  /** How the page writes the key (Mail's `keyText`); defaults to the app's. */
  keyHint?: (def: ItemActionDef) => string | null;
};

/** A mode row action's id, name and key from the one action list, without what it does. */
export function itemActionRowName(
  kind: ItemKind,
  action: ItemActionId,
  opts: ItemActionRowOpts = {},
): Omit<BottomBarAction, "run"> {
  const def = itemAction(kind, action);
  const keyHint = opts.keyHint
    ? opts.keyHint(def)
    : itemActionKeyLabel(def, isMacPlatform(), opts.on);
  return {
    id: opts.id ?? action,
    label: itemActionName(def, { on: opts.on, state: opts.state }),
    ...(keyHint ? { keyHint } : {}),
    ...(opts.disabled !== undefined ? { disabled: opts.disabled } : {}),
    ...(opts.primary ? { primary: true } : {}),
  };
}

/**
 * A mode row's action from the one action list (SN-11, AC36): its name and key are the
 * list's; the page gives what it does. A row acting on several selected items passes
 * `on: "row"` for the names and keys the list keeps for it (`variants.row`); a row about
 * one item (Tasks' triage, Mail's Set aside) uses the list's own.
 */
export function itemActionRow(
  kind: ItemKind,
  action: ItemActionId,
  run: () => void,
  opts: ItemActionRowOpts = {},
): BottomBarAction {
  return { ...itemActionRowName(kind, action, opts), run };
}

/** How many actions show before More ▾ (82b's cap). */
export const BOTTOM_BAR_MODE_CAP = 6;

let current: BottomBarMode | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Turn a mode on (it replaces whatever mode was on). */
export function setBottomBarMode(mode: BottomBarMode): void {
  current = mode;
  emit();
}

/** Turn a mode off, if it's still the one on. */
export function clearBottomBarMode(id: string): void {
  if (current?.id !== id) return;
  current = null;
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The mode on now, or null (the bar shows its tools). */
export function useBottomBarMode(): BottomBarMode | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/**
 * Own the bar's mode while `mode` is set: on while it's given, off when it
 * goes null or the owner unmounts. Pass a stable object (memoised), so the
 * bar redraws only when the mode changes.
 */
export function useBottomBarModeOwner(mode: BottomBarMode | null): void {
  useEffect(() => {
    if (!mode) return;
    setBottomBarMode(mode);
    return () => clearBottomBarMode(mode.id);
  }, [mode]);
}

// ── Hidden tools ────────────────────────────────────────────────────────────
// A page where a tool means nothing hides it while it shows (Mail on the web has no
// compose: specs/mail-improve.md §5). Each owner hides its own set; a tool shows again
// once no owner hides it. The tools are the top bar's New and Search since dock and
// island LC-3 (`top-bar-right.tsx`); Quick capture has only its key now, so hiding
// "capture" changes nothing on screen.

export type BottomBarTool = "search" | "capture" | "create";

const hiders = new Map<symbol, readonly BottomBarTool[]>();
let hidden: ReadonlySet<BottomBarTool> = new Set();

function recomputeHidden() {
  hidden = new Set([...hiders.values()].flat());
  emit();
}

/** The tools hidden now. */
export function useHiddenBottomBarTools(): ReadonlySet<BottomBarTool> {
  return useSyncExternalStore(
    subscribe,
    () => hidden,
    () => hidden,
  );
}

/** Hides `tools` while the calling component is mounted. Pass a stable array. */
export function useHideBottomBarTools(tools: readonly BottomBarTool[]): void {
  useEffect(() => {
    const key = Symbol("bottom-bar-hider");
    hiders.set(key, tools);
    recomputeHidden();
    return () => {
      hiders.delete(key);
      recomputeHidden();
    };
  }, [tools]);
}

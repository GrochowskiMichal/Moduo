// Items opened in the right panel from outside the page (SN-5: ⌘↵ on a result in the bar,
// spec §2.3, AC13). A page's own "← item" stack (usePanelStack) belongs to its state; the bar
// is global, so what it opens sits in one small store here, kept per module, and whichever
// RightPanel that module mounts shows it on top of its own items, the way a reference opened
// from the panel shows (its card, "Open in …"). Back pops it first; a view switch drops it.

import { useSyncExternalStore } from "react";

import {
  dispatchLayoutPanelsSet,
  readFeaturePanelState,
  routeToFeatureLayout,
} from "../../features/layout/panel-events";
import { useReferences } from "../../features/spine/references/context";
import { referenceKind } from "../../features/spine/references/kinds";
import {
  ReferencePanelBody,
  referencePanelOpen,
  referencePanelTitle,
} from "../../features/spine/references/ui/reference-panel";
import { itemKindOf } from "../../lib/actions/item-actions";
import type { PanelModule } from "../../lib/panel-registry";
import type { PanelItem } from "./right-panel";

export type PeekEntry = { key: string; type: string; id: string; title: string };
type PeekState = { module: PanelModule; stack: readonly PeekEntry[] } | null;

const PANEL_MODULES: Record<string, PanelModule> = {
  "/tasks": "tasks",
  "/calendar": "calendar",
  "/email": "email",
  "/notes": "notes",
  "/contacts": "contacts",
  "/chat": "chat",
};

let state: PeekState = null;
const listeners = new Set<() => void>();
const NONE: readonly PeekEntry[] = [];

function set(next: PeekState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The module whose right panel is on this page, or null (Home and Settings have none). */
export function panelModuleAt(pathname: string): PanelModule | null {
  const module = PANEL_MODULES[pathname];
  return module && routeToFeatureLayout(pathname) === module ? module : null;
}

/**
 * Whether `type` can show as an item in a panel: the reference card knows its kind, and it
 * isn't a chat message (a message opens in its conversation).
 */
export function canPeek(type: string): boolean {
  return referenceKind(type) !== "other" && itemKindOf(type) !== "message";
}

/**
 * Open an item in the right panel of the page at `pathname`, opening the panel if it's
 * closed. False when that page has no right panel or the item can't show there: the caller
 * opens it in full instead.
 */
export function openInRightPanel(
  item: { type: string; id: string; title: string },
  pathname: string,
): boolean {
  const module = panelModuleAt(pathname);
  if (!module || !canPeek(item.type)) return false;
  const entry: PeekEntry = { key: `peek:${item.type}:${item.id}`, ...item };
  // Another module's items were for another page: they go.
  const stack = state?.module === module ? state.stack : NONE;
  if (stack[stack.length - 1]?.key !== entry.key) set({ module, stack: [...stack, entry] });
  const panels = readFeaturePanelState(module);
  if (!panels.right) dispatchLayoutPanelsSet({ feature: module, left: panels.left, right: true });
  return true;
}

/** Drop what was peeked when the page at `pathname` doesn't show that module's panel. */
export function dropPanelPeekOffPage(pathname: string): void {
  if (state && panelModuleAt(pathname) !== state.module) set(null);
}

export function popPanelPeek(): void {
  if (state && state.stack.length > 0) set({ ...state, stack: state.stack.slice(0, -1) });
}

export function clearPanelPeek(): void {
  if (state) set(null);
}

/** For tests: forget everything. */
export function resetPanelPeekForTests(): void {
  set(null);
}

/** The entries opened into this module's panel, oldest first. */
export function usePanelPeekEntries(module: PanelModule): readonly PeekEntry[] {
  return useSyncExternalStore(
    subscribe,
    () => (state?.module === module ? state.stack : NONE),
    () => NONE,
  );
}

/** Those entries as panel items: the reference card, titled as this reader may see it. */
export function usePanelPeekItems(module: PanelModule): PanelItem[] {
  const entries = usePanelPeekEntries(module);
  const refs = entries.map((e) => ({ type: e.type, id: e.id }));
  const stateOf = useReferences(refs);
  return entries.map((entry) => {
    const ref = { type: entry.type, id: entry.id };
    const refState = stateOf(ref);
    return {
      key: entry.key,
      title: refState ? referencePanelTitle(ref, refState) : entry.title,
      render: () => <ReferencePanelBody reference={ref} />,
      open: referencePanelOpen(ref, refState),
    };
  });
}

/** What's open in the panels now (tests read it; components use the hooks). */
export function panelPeekNow(): { module: PanelModule; keys: string[] } | null {
  return state ? { module: state.module, keys: state.stack.map((e) => e.key) } : null;
}

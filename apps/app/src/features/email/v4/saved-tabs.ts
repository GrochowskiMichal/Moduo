// Which saved searches are Inbox tabs (specs/mail-v4.md §2, call 6 a): up to six.
// "+" (or the left panel's Make a tab) adds one; a tab's × removes it at once, with
// Undo in the toast putting it back in place. Stored on the search's own Settings
// item (`saved_search`, its open value gains `tab`), so it follows the person; a lab
// scenario's searches are kept in memory only (never written to Settings). One
// store for the tab strip and the left panel's tab mark, kept for the signed-in
// person only (S5): the next person in the same app session starts clean.

import { useEffect, useMemo, useSyncExternalStore } from "react";

import { getRuntime } from "@/lib/runtime";
import { useAuth } from "@/providers/auth-provider";

import { type SavedSearch, savedSearchValue } from "../search/palette";

/** Tabs made from saved searches, at most (6 a). */
export const MAX_SEARCH_TABS = 6;

/** The tab id a saved search's tab carries (`MailTab.customTabId`); never sent to the engine. */
export const searchTabId = (savedId: string) => `ss:${savedId}`;
export const savedIdOf = (customTabId: string | null | undefined) =>
  customTabId?.startsWith("ss:") ? customTabId.slice(3) : null;

/** Each saved search's tab flag as this device last set it (overrides the stored one). */
let overrides: ReadonlyMap<string, boolean> = new Map();
/** Whose flags (and tab Undo) these are. */
let owner: string | null = null;
const NO_FLAGS: ReadonlyMap<string, boolean> = new Map();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Makes `who` the person the flags are kept for; another person's go. */
function claim(who: string | null) {
  if (owner === who) return;
  owner = who;
  overrides = new Map();
  tabUndo = null;
  emit();
}

/** Sets one search's tab flag here and, for a real search, on its Settings item. */
export function setSearchTab(search: SavedSearch, tab: boolean): void {
  const next = new Map(overrides);
  next.set(search.id, tab);
  overrides = next;
  emit();
  if (search.lab) return;
  const email = getRuntime()?.email;
  void email
    ?.upsertSetting({
      id: search.id,
      kind: "saved_search",
      value: { ...savedSearchValue(search.query, search.name), tab },
      position: search.position,
    })
    .catch(() => {});
}

/** A removed tab's way back while its toast is the latest action (⌘Z). */
let tabUndo: (() => void) | null = null;

export function rememberTabUndo(restore: () => void): void {
  tabUndo = restore;
}

/** Any other action makes the tab's Undo stale: ⌘Z then undoes that action. */
export function forgetTabUndo(): void {
  tabUndo = null;
}

/** ⌘Z: puts the last removed tab back; false when there is none to put back. */
export function undoTabRemoval(): boolean {
  const restore = tabUndo;
  tabUndo = null;
  restore?.();
  return restore !== null;
}

/** Forgets this device's flags (tests). */
export function resetSearchTabsForTest(): void {
  owner = null;
  overrides = new Map();
  tabUndo = null;
  emit();
}

/** A deleted search's flag goes with it. */
export function forgetSearchTab(savedId: string): void {
  if (!overrides.has(savedId)) return;
  overrides = new Map([...overrides].filter(([id]) => id !== savedId));
  emit();
}

/** The saved searches shown as tabs, in the left panel's order, capped at six. */
export function useSearchTabs(saved: readonly SavedSearch[]): SavedSearch[] {
  const { userId } = useAuth();
  const read = () => (owner === userId ? overrides : NO_FLAGS);
  const map = useSyncExternalStore(subscribe, read, read);
  useEffect(() => claim(userId), [userId]);
  // A search deleted elsewhere drops its flag here too.
  useEffect(() => {
    const live = new Set(saved.map((s) => s.id));
    if ([...overrides.keys()].some((id) => !live.has(id))) {
      overrides = new Map([...overrides].filter(([id]) => live.has(id)));
      emit();
    }
  }, [saved]);
  return useMemo(
    () => saved.filter((s) => map.get(s.id) ?? s.tab === true).slice(0, MAX_SEARCH_TABS),
    [saved, map],
  );
}

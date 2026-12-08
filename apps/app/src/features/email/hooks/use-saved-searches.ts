// MR-13 — the saved searches pinned to Mail's rail (`saved_search` settings
// items, MR-7); a failed read shows none. In "fixture" mode the lab scenario's
// saved searches join them (the `v4` world's, MV4-2a), loaded on demand so the
// fixture stays out of the main bundle. Mail v4's "Save as search" (MV4-8) adds
// one here at once, and the left panel's menu renames and deletes one (S1); each
// is written to Settings, except in fixture mode (a lab search, kept in memory
// like the scenario's), and Settings is read again once the write lands. A save
// that fails is dropped again, with a toast.
//
// What this session changed is kept for the signed-in person only (S5): the next
// person in the same app session never sees the last one's searches.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { getRuntime } from "../../../lib/runtime";
import { useAuth } from "../../../providers/auth-provider";
import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { readSavedSearches, type SavedSearch, savedSearchValue } from "../search/palette";

const NONE: SavedSearch[] = [];

/** This session's changes, for one person: added, renamed and deleted searches. */
type Local = {
  owner: string | null;
  added: readonly SavedSearch[];
  renamed: ReadonlyMap<string, string>;
  deleted: ReadonlySet<string>;
  /** Bumped when a write lands: the hooks read Settings again. */
  version: number;
};

const empty = (owner: string | null): Local => ({
  owner,
  added: NONE,
  renamed: new Map(),
  deleted: new Set(),
  version: 0,
});

let local: Local = empty(null);
/** Nothing changed this session (another person's changes read as this). */
const UNCHANGED = empty(null);
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function set(next: Local) {
  local = next;
  for (const l of listeners) l();
}

/** Makes `owner` the person this session's changes are kept for (another's go). */
function claim(owner: string | null) {
  if (local.owner !== owner) set(empty(owner));
}

const isLab = () => mailEngineMode() === "fixture";

function upsert(search: SavedSearch, tab: boolean | undefined) {
  return getRuntime()?.email.upsertSetting({
    id: search.id,
    kind: "saved_search",
    value: { ...savedSearchValue(search.query, search.name), ...(tab ? { tab: true } : {}) },
    position: search.position,
  });
}

/** A write landed: the mounted hooks read Settings again. */
const landed = (owner: string | null) => {
  if (local.owner === owner) set({ ...local, version: local.version + 1 });
};

/** Saves `query` as a search named from it, after the `position` searches there are
 *  (an undone delete brings its name and its tab back in the same write). */
export function addSavedSearch(
  query: string,
  position: number,
  name?: string,
  tab = false,
): SavedSearch {
  const value = savedSearchValue(query, name);
  const lab = isLab();
  const search: SavedSearch = {
    id: crypto.randomUUID(),
    name: String(value.name),
    query: String(value.query),
    position,
    ...(tab ? { tab: true } : {}),
    ...(lab ? { lab: true } : {}),
  };
  const owner = local.owner;
  set({ ...local, added: [...local.added, search] });
  if (!lab) {
    const write = upsert(search, tab);
    void write?.then(
      () => landed(owner),
      () => {
        // A save that didn't land isn't saved: it leaves the list, with a toast (S13).
        if (local.owner === owner)
          set({ ...local, added: local.added.filter((s) => s.id !== search.id) });
        toast(`Couldn't save the search ${search.name}. Try again.`);
      },
    );
  }
  return search;
}

/** Renames a saved search (its tab flag rides along, so neither write undoes the other). */
export function renameSavedSearch(search: SavedSearch, name: string, tab: boolean): void {
  const next = name.trim();
  if (!next || next === search.name) return;
  const owner = local.owner;
  const renamed = new Map(local.renamed);
  renamed.set(search.id, next);
  set({ ...local, renamed });
  if (search.lab) return;
  void upsert({ ...search, name: next }, tab)?.then(
    () => landed(owner),
    () => {
      if (local.owner !== owner) return;
      const back = new Map(local.renamed);
      back.delete(search.id);
      set({ ...local, renamed: back });
      toast(`Couldn't rename the search ${search.name}. Try again.`);
    },
  );
}

/** Deletes a saved search from Settings; it leaves the list at once. */
export function deleteSavedSearch(search: SavedSearch): void {
  const owner = local.owner;
  set({ ...local, deleted: new Set([...local.deleted, search.id]) });
  if (search.lab) return;
  void getRuntime()
    ?.email.deleteSetting({ id: search.id })
    .then(
      () => landed(owner),
      () => {
        if (local.owner !== owner) return;
        const back = new Set(local.deleted);
        back.delete(search.id);
        set({ ...local, deleted: back });
        toast(`Couldn't delete the search ${search.name}. Try again.`);
      },
    );
}

/** Forgets this session's saved searches (tests). */
export function resetAddedSearchesForTest(): void {
  set(empty(null));
}

/** The saved searches Settings holds for `userId`, read again after each write. */
function useStored(userId: string | null, version: number): SavedSearch[] {
  const [saved, setSaved] = useState<{ owner: string | null; items: SavedSearch[] } | null>(null);
  useEffect(() => {
    const runtime = getRuntime();
    if (!runtime) return;
    let live = true;
    runtime.email
      .listSettings()
      .then((items) => {
        if (live) setSaved({ owner: userId, items: readSavedSearches(items) });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [userId, version]);
  return saved && saved.owner === userId ? saved.items : NONE;
}

/** The lab scenario's saved searches (fixture mode only). */
function useLab(): SavedSearch[] {
  const [lab, setLab] = useState<SavedSearch[]>(NONE);
  useEffect(() => {
    if (!isLab()) return;
    let live = true;
    void import("../testing/fixture-settings").then((m) => {
      const items = readSavedSearches(m.fixtureSettingsItems(mailFixtureScenario())).map((s) => ({
        ...s,
        lab: true,
      }));
      if (live && items.length > 0) setLab(items);
    });
    return () => {
      live = false;
    };
  }, []);
  return lab;
}

export function useSavedSearches(): SavedSearch[] {
  const { userId } = useAuth();
  const snapshot = useSyncExternalStore(
    subscribe,
    () => local,
    () => local,
  );
  // Another person's changes never show: until the claim lands, nothing of theirs.
  const mine = snapshot.owner === userId ? snapshot : UNCHANGED;
  useEffect(() => claim(userId), [userId]);
  const saved = useStored(userId, mine.version);
  const lab = useLab();
  return useMemo(() => {
    const ids = new Set(saved.map((s) => s.id));
    const all = [...saved, ...lab, ...mine.added.filter((s) => !ids.has(s.id))];
    const out = all
      .filter((s) => !mine.deleted.has(s.id))
      .map((s) => {
        const name = mine.renamed.get(s.id);
        return name && name !== s.name ? { ...s, name } : s;
      });
    const same = out.length === saved.length && out.every((s, i) => s === saved[i]);
    return same ? saved : out;
  }, [saved, lab, mine]);
}

// MR-13 — the saved searches pinned to Mail's rail (`saved_search` settings
// items, MR-7), read once on mount; a failed read shows none. In "fixture" mode
// the lab scenario's saved searches join them (the `v4` world's, MV4-2a), loaded
// on demand so the fixture stays out of the main bundle. Mail v4's "Save as search"
// (MV4-8) adds one here at once; it is written to Settings, except in fixture mode
// (a lab search, kept in memory like the scenario's).

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { getRuntime } from "../../../lib/runtime";
import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { readSavedSearches, type SavedSearch, savedSearchValue } from "../search/palette";

const NONE: SavedSearch[] = [];

/** Searches saved in this session, shown before Settings reads them back. */
let added: readonly SavedSearch[] = NONE;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Saves `query` as a search named from it, after the `position` searches there are. */
export function addSavedSearch(query: string, position: number): SavedSearch {
  const value = savedSearchValue(query);
  const lab = mailEngineMode() === "fixture";
  const search: SavedSearch = {
    id: crypto.randomUUID(),
    name: String(value.name),
    query: String(value.query),
    position,
    ...(lab ? { lab: true } : {}),
  };
  added = [...added, search];
  for (const l of listeners) l();
  if (!lab)
    void getRuntime()
      ?.email.upsertSetting({ id: search.id, kind: "saved_search", value, position })
      .catch(() => {});
  return search;
}

/** Forgets this session's saved searches (tests). */
export function resetAddedSearchesForTest(): void {
  added = NONE;
  for (const l of listeners) l();
}

export function useSavedSearches(): SavedSearch[] {
  const [saved, setSaved] = useState<SavedSearch[]>(NONE);
  const [lab, setLab] = useState<SavedSearch[]>(NONE);
  useEffect(() => {
    const runtime = getRuntime();
    if (!runtime) return;
    let live = true;
    runtime.email
      .listSettings()
      .then((items) => {
        if (live) setSaved(readSavedSearches(items));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (mailEngineMode() !== "fixture") return;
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
  const mine = useSyncExternalStore(
    subscribe,
    () => added,
    () => added,
  );
  return useMemo(() => {
    const ids = new Set(saved.map((s) => s.id));
    const out = [...saved, ...lab, ...mine.filter((s) => !ids.has(s.id))];
    return out.length === saved.length ? saved : out;
  }, [saved, lab, mine]);
}

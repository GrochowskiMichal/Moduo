// MR-13 — the saved searches pinned to Mail's rail (`saved_search` settings
// items, MR-7), read once on mount; a failed read shows none. In "fixture" mode
// the lab scenario's saved searches join them (the `v4` world's, MV4-2a), loaded
// on demand so the fixture stays out of the main bundle.

import { useEffect, useMemo, useState } from "react";

import { getRuntime } from "../../../lib/runtime";
import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { readSavedSearches, type SavedSearch } from "../search/palette";

const NONE: SavedSearch[] = [];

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
  return useMemo(() => (lab.length > 0 ? [...saved, ...lab] : saved), [saved, lab]);
}

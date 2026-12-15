// The values of a scoped module's server chips (SN-15): Notes' folders and tags, Calendar's
// calendars, Contacts' companies, tags and statuses, as `search_filter_choices` lists them.

import {
  SEARCH_FILTER_MODULES,
  type SearchFilterChoice,
  type SearchFilterModule,
} from "@contracts/search";
import { useEffect, useState } from "react";

import type { ModuoRuntime } from "../../../../lib/runtime.types";
import type { BarModuleId } from "../scope";

function filterModule(scope: BarModuleId): SearchFilterModule | null {
  return (SEARCH_FILTER_MODULES as readonly string[]).includes(scope)
    ? (scope as SearchFilterModule)
    : null;
}

/**
 * Read once each time Search is scoped to a module that has them: the values, null while
 * they load, or "missing" when this database can't filter yet (the chips stay hidden).
 */
export type ServerChoices = readonly SearchFilterChoice[] | null | "missing";

export function useServerChoices(args: {
  open: boolean;
  scope: BarModuleId;
  runtime: ModuoRuntime | null;
  workspaceId: string | null;
}): ServerChoices {
  const { open, scope, runtime, workspaceId } = args;
  const module = filterModule(scope);
  const key = open && module && workspaceId ? `${workspaceId}|${module}` : "";
  const [loaded, setLoaded] = useState<{
    key: string;
    rows: readonly SearchFilterChoice[] | "missing";
  } | null>(null);
  useEffect(() => {
    if (!key || !runtime || !workspaceId || !module) return;
    let live = true;
    runtime.spine
      .searchFilterChoices({ workspaceId, module })
      .then((rows) => {
        if (live) setLoaded({ key, rows: rows ?? "missing" });
      })
      .catch(() => {
        // A menu that can't load shows nothing to pick; the search itself still runs.
        if (live) setLoaded({ key, rows: [] });
      });
    return () => {
      live = false;
    };
  }, [key, module, runtime, workspaceId]);
  return loaded && loaded.key === key ? loaded.rows : null;
}

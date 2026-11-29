// Mail v4's Inbox tabs (specs/mail-v4.md §2): Personal, your tabs (saved searches,
// up to six), Notifications, Newsletters. A tab with nothing in it hides, except the
// one you're on, and the last one never hides. Counts are unread conversations, the
// same number the left panel shows. A saved search's tab reads the search over the
// Inbox (the engine's lists know only the classifier's tabs); the classifier's tabs
// are probed with a one-row read to know whether they hold anything.

import { useEffect, useMemo, useState } from "react";

import { mailViewKey } from "@/lib/runtime.types";
import type {
  MailCounts,
  MailEngine,
  MailTab,
  MailThreadRow,
  MailView,
} from "@/lib/runtime.types.mail-engine";
import { getResolvedTimeRegion } from "@/lib/time-region";

import type { SavedSearch } from "../search/palette";
import { parseV4Query, type V4QueryContext } from "../search/v4-query";
import { sameTab } from "../ui/mail-tabs";
import { savedIdOf, searchTabId, useSearchTabs } from "./saved-tabs";

export type V4TabDef = {
  tab: MailTab;
  label: string;
  /** Unread conversations; null while unknown (a skeleton). */
  unread: number | null;
  /** The saved search behind a tab made from one. */
  search: SavedSearch | null;
};

const BUILT_IN: readonly { tab: MailTab; label: string }[] = [
  { tab: { kind: "personal" }, label: "Personal" },
  { tab: { kind: "notifications" }, label: "Notifications" },
  { tab: { kind: "newsletters" }, label: "Newsletters" },
];

/** A search tab's read: the most rows it holds (its count beyond is not shown). */
const SEARCH_LIMIT = 500;

/** How a tab's saved search reads: today's clock and region, what the engine filters. */
function tabQueryContext(engine: MailEngine): V4QueryContext {
  const region = getResolvedTimeRegion();
  return {
    nowMs: Date.now(),
    weekStartsOn: region.weekStartsOn,
    dateOrder: region.dateOrder,
    caps: {
      fileKinds: !!engine.searchFilters?.fileKinds,
      larger: !!engine.searchFilters?.largerThan,
      setAside: !!engine.setAside,
    },
  };
}

/** The saved searches' rows in the Inbox, by search id; refetched when threads change. */
function useSearchTabRows(
  engine: MailEngine | null,
  searches: readonly SavedSearch[],
  version: number,
  accountId: string | null,
): Readonly<Record<string, MailThreadRow[]>> {
  const [rows, setRows] = useState<Readonly<Record<string, MailThreadRow[]>>>({});
  const key = searches.map((s) => `${s.id}:${s.query}`).join("|");
  useEffect(() => {
    if (!engine || searches.length === 0) return;
    let live = true;
    void Promise.all(
      searches.map(async (s) => {
        // Mail v4's grammar (MV4-8): a saved "has:pdf last month" keeps its filters.
        const query = {
          ...parseV4Query(s.query, tabQueryContext(engine)).query,
          inRole: "inbox" as const,
        };
        const found = await engine.search({ query, limit: SEARCH_LIMIT, accountId });
        const inbox = found
          // In the Inbox: neither snoozed nor set aside (MV4-6).
          .filter((r) => r.snoozedUntilMs === null && r.setAsideAtMs == null)
          .sort((a, b) => b.lastDateMs - a.lastDateMs);
        return [s.id, inbox] as const;
      }),
    ).then(
      (pairs) => {
        if (live) setRows(Object.fromEntries(pairs));
      },
      () => {},
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, key, version, accountId]);
  return rows;
}

/** Whether each classifier tab holds anything (a one-row read), by tab kind. */
function useTabPresence(
  engine: MailEngine | null,
  view: MailView,
  version: number,
  enabled: boolean,
): Readonly<Record<string, boolean>> | null {
  const [present, setPresent] = useState<Readonly<Record<string, boolean>> | null>(null);
  const viewKey = mailViewKey(view);
  useEffect(() => {
    if (!engine || !enabled) return;
    let live = true;
    void Promise.all(
      BUILT_IN.map(async ({ tab }) => {
        const page = await engine.listThreads({ view, tab, limit: 1 });
        // A tab whose read left an account out may hold mail: it stays.
        return [tab.kind, page.rows.length > 0 || (page.unavailable?.length ?? 0) > 0] as const;
      }),
    ).then(
      (pairs) => {
        if (live) setPresent(Object.fromEntries(pairs));
      },
      () => {},
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, viewKey, version, enabled]);
  return present;
}

export type V4Tabs = {
  /** Every tab, in order. */
  all: V4TabDef[];
  /** The tabs shown: empty ones hide, except the current one and the last. */
  shown: V4TabDef[];
  /** A saved search's tab rows, or null for a classifier tab. */
  rowsFor(tab: MailTab): MailThreadRow[] | null;
  /** Whether the search tab's rows have arrived. */
  searchLoaded(tab: MailTab): boolean;
};

export function useV4Tabs(args: {
  enabled: boolean;
  engine: MailEngine | null;
  version: number;
  counts: MailCounts | null;
  /** Where counts are keyed: the scoped account's inbox, else the unified inbox. */
  countView: MailView;
  accountId: string | null;
  saved: readonly SavedSearch[];
  current: MailTab;
  /** False while mail is still arriving (a first sync): no tab hides yet. */
  settled?: boolean;
}): V4Tabs {
  const { enabled, engine, version, counts, countView, accountId, saved, current } = args;
  const settled = args.settled ?? true;
  const searches = useSearchTabs(saved);
  const searchRows = useSearchTabRows(enabled ? engine : null, searches, version, accountId);
  const present = useTabPresence(engine, countView, version, enabled);
  const all = useMemo(() => {
    const count = (tab: MailTab) =>
      counts ? (counts.byViewKey[mailViewKey(countView, tab)] ?? 0) : null;
    const mine: V4TabDef[] = searches.map((s) => {
      const rows = searchRows[s.id];
      return {
        tab: { kind: "custom", customTabId: searchTabId(s.id) },
        label: s.name,
        unread: rows ? rows.filter((r) => r.unread).length : null,
        search: s,
      };
    });
    const [personal, ...rest] = BUILT_IN.map((b) => ({ ...b, unread: count(b.tab), search: null }));
    return [personal!, ...mine, ...rest];
  }, [searches, searchRows, counts, countView]);
  const shown = useMemo(() => {
    const holds = (t: V4TabDef) => {
      if (!settled) return true;
      if (t.search) return (searchRows[t.search.id]?.length ?? 1) > 0;
      return present ? present[t.tab.kind] !== false : true;
    };
    const out = all.filter((t) => holds(t) || sameTab(t.tab, current));
    return out.length > 0 ? out : all.slice(0, 1);
  }, [all, present, searchRows, current, settled]);
  return {
    all,
    shown,
    rowsFor: (tab) => {
      const id = savedIdOf(tab.kind === "custom" ? tab.customTabId : null);
      return id ? (searchRows[id] ?? []) : null;
    },
    searchLoaded: (tab) => {
      const id = savedIdOf(tab.kind === "custom" ? tab.customTabId : null);
      return id ? searchRows[id] !== undefined : true;
    },
  };
}

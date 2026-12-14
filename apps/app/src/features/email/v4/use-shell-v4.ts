// The shell's list source with Mail v4 on or off (MV4-2), kept out of mail-shell.tsx:
// which tabs exist (today's classifier tabs, or v4's Personal, saved-search tabs,
// Notifications and Newsletters), the tab the list reads, its rows (the engine's
// window, or a saved search's results) and v4's open-in-place state.

import { type Dispatch, type SetStateAction, useMemo, useState } from "react";

import type {
  MailAccount,
  MailCounts,
  MailEngine,
  MailTab,
  MailThreadRow,
  MailView,
} from "@/lib/runtime.types.mail-engine";

import type { SavedSearch } from "../search/palette";
import type { MailSelection } from "../shell/selection";
import { type ThreadWindow, useThreadWindow } from "../shell/use-thread-window";
import type { MailStore } from "../store/mail-store";
import { liveTab, type MailTabDef, mailTabs } from "../ui/mail-tabs";
import { type MailDisplay, useMailDisplay } from "./display";
import { useV4List, type V4List } from "./use-v4-list";
import { useV4Tabs, type V4Tabs } from "./use-v4-tabs";

const INBOX: MailView = { kind: "unified", role: "inbox" };

export type ShellList = {
  display: MailDisplay;
  setDisplay: (patch: Partial<MailDisplay>) => void;
  v4Tabs: V4Tabs;
  tabs: MailTabDef[];
  tab: MailTab;
  /** The tab the engine's window reads; null outside the tabbed Inbox. */
  listTab: MailTab | null;
  win: ThreadWindow;
  rows: MailThreadRow[];
  loading: boolean;
};

export function useShellList(a: {
  v4: boolean;
  store: MailStore;
  engine: MailEngine | null;
  version: number;
  counts: MailCounts | null;
  view: MailView;
  tabbed: boolean;
  /** The scoped account's inbox, where its counts are keyed. */
  scopedInbox: MailView | undefined;
  scoped: string | null;
  accounts: readonly MailAccount[];
  saved: readonly SavedSearch[];
  customTabs: readonly { id: string; label: string }[];
  picked: MailTab;
  /** v4's Outbox (MV4-7, the compose port's entries) and Recently seen (MV4-9) as rows;
   *  null to read the engine's window. */
  placeRows?: { rows: MailThreadRow[]; loaded: boolean } | null;
}): ShellList {
  const [display, setDisplay] = useMailDisplay(a.store);
  const v4Tabbed = a.v4 && a.tabbed && display.inbox === "tabs";
  const v4Tabs = useV4Tabs({
    enabled: v4Tabbed,
    engine: a.engine,
    version: a.version,
    counts: a.counts,
    countView: a.scopedInbox ?? INBOX,
    accountId: a.scoped,
    saved: a.saved,
    current: a.picked,
    settled: !a.accounts.some((x) => x.syncState === "first_sync"),
  });
  const shown = v4Tabs.shown;
  const { v4, customTabs } = a;
  const tabs = useMemo(
    () => (v4 ? shown.map((t) => ({ tab: t.tab, label: t.label })) : mailTabs(customTabs)),
    [v4, shown, customTabs],
  );
  // A tab deleted while selected falls back to Personal (spec edge cases).
  const tab = liveTab(tabs, a.picked);
  // v4 Sections, Cards and Simple list read the whole Inbox.
  const tabbedList = a.tabbed && (!a.v4 || v4Tabbed);
  const listTab = tabbedList ? tab : null;
  const searchRows = v4Tabbed ? v4Tabs.rowsFor(tab) : null;
  // Recently seen (MV4-9) is never the engine's list: its rows come in `placeRows`.
  const unlisted = !!searchRows || a.view.kind === "recent";
  const win = useThreadWindow(unlisted ? null : a.engine, a.view, listTab, a.version, a.scoped);
  const place = a.placeRows ?? null;
  const rows = place?.rows ?? searchRows ?? win.rows;
  const loading = place ? !place.loaded : searchRows ? !v4Tabs.searchLoaded(tab) : win.loading;
  return { display, setDisplay, v4Tabs, tabs, tab, listTab, win, rows, loading };
}

export type ShellOpen = {
  fullOpen: boolean;
  setFullOpen: Dispatch<SetStateAction<boolean>>;
  /** The conversation reading now: in v4 Full only while one is open. */
  opened: string | null;
  list: V4List;
};

/** v4 Full's open-in-place state and the v4 list's items beside the shell's selection. */
export function useShellOpen(a: {
  v4: boolean;
  display: MailDisplay;
  /** Opens with an email open (a deep link). */
  initialOpen?: boolean;
  sel: MailSelection;
  rows: readonly MailThreadRow[];
  tabbed: boolean;
  nowMs: number;
}): ShellOpen {
  const [fullOpen, setFullOpen] = useState(a.initialOpen === true);
  // v4 Full: the cursor moves without opening; only an open email reads.
  const closed = a.v4 && a.display.layout === "full" && !fullOpen;
  const opened = closed ? null : a.sel.cursor;
  const list = useV4List({
    enabled: a.v4,
    rows: a.rows,
    layout: a.tabbed ? a.display.inbox : "place",
    openId: opened,
    nowMs: a.nowMs,
  });
  return { fullOpen, setFullOpen, opened, list };
}

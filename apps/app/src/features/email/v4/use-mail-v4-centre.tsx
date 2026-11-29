// Mail v4's centre wired to the shell's state (specs/mail-v4.md §2, §11): the
// shell keeps the selection, the triage verbs and Undo (mail-shell.tsx); this turns
// them into the centre's props, the v4 keys (Enter opens in place in Full, Esc
// goes back, ⇧E is "Done all" in a section or an opened group), the bar's mode
// row and the right card's who-summary while several are picked.

import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useMemo,
  useState,
} from "react";

import { RightPanel } from "@/components/app/right-panel";
import type { LabelColor } from "@/components/tag-colors";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import type {
  MailAccount,
  MailAsideOp,
  MailEngine,
  MailMailbox,
  MailOpInput,
  MailTab,
  MailThreadRow,
  MailView,
} from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";
import { useAuth } from "@/providers/auth-provider";

import { dispatchOpenSettings } from "../../settings/settings-events";
import type { MailKeyId } from "../keys";
import { MAIL_V4_PANEL_ORDER, showMailPanel, toggleMailPanel } from "../panels/side-panel";
import type { SavedSearch } from "../search/palette";
import { EMPTY_SELECTION, type MailSelection, pickRange, togglePick } from "../shell/selection";
import type { ThreadWindow } from "../shell/use-thread-window";
import type { MailPanelView, MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import { formatRowTime, upcoming, upcomingDay } from "../ui/mail-row-model";
import { MAIL_TRIAGE_TOAST, SMART_VIEW_NAMES } from "../ui/mail-shell-parts";
import type { MailConnectProvider, mailListState } from "../ui/mail-states";
import { KEYED_TOAST } from "../ui/mail-toast";
import type { MailDisplay } from "./display";
import { dragActions } from "./drag-actions";
import { useV4Drag } from "./drag-state";
import { V4FirstRunPage } from "./first-run";
import { groupDomainFor, ungroupFor } from "./grouped-senders";
import { keyText } from "./keys-platform";
import { type MailRowExtras, sectionOf, type V4Item } from "./list-model";
import { V4CouldntLoad, V4FirstSync, V4Offline } from "./mail-list-states";
import type { MailV4CentreProps, V4CentreBody } from "./mail-v4-centre";
import { emailV4PanelViews } from "./panel-views-v4";
import { V4ArchiveHistory, V4PlaceEmpty, V4PlaceLine } from "./place-parts";
import {
  mergeExtras,
  v4PlaceExtras,
  type V4PlaceKey,
  v4PlaceKey,
  v4PlaceTitle,
} from "./places-model";
import { forgetTabUndo, rememberTabUndo, setSearchTab } from "./saved-tabs";
import { v4SearchSlot } from "./search-states";
import { useV4SelectionMode, V4SelectionSummary } from "./selection";
import { requestSendAgain } from "./send-again";
import { useCompanies, useRowExtras } from "./use-row-extras";
import { useSetAsidePage } from "./use-set-aside-page";
import { useV4Agents } from "./use-v4-agents";
import type { V4AsideSlot } from "./use-v4-aside";
import type { V4List } from "./use-v4-list";
import type { V4ReaderSlot } from "./use-v4-reader";
import { isStillRowId, type V4SearchBinding } from "./use-v4-search";
import type { V4TabDef, V4Tabs } from "./use-v4-tabs";

type Act = (
  kind: MailOpInput["kind"] | MailAsideOp,
  ids: string[],
  args?: MailOpInput["args"],
  opts?: { teach?: string },
) => Promise<unknown>;

export type MailV4CentreArgs = {
  /** Mail v4 is on (the hooks run either way; off, they stay idle). */
  enabled: boolean;
  store: MailStore;
  engine: MailEngine | null;
  now: () => number;
  view: MailView;
  tabbed: boolean;
  /** The place's name outside the Inbox. */
  folderName: string;
  /** Each account's folders: an account's Archive is a place too (MV4-9). */
  mailboxes?: Readonly<Record<string, readonly MailMailbox[]>>;
  display: MailDisplay;
  setDisplay: (patch: Partial<MailDisplay>) => void;
  v4Tabs: V4Tabs;
  tab: MailTab;
  switchTab: (tab: MailTab) => void;
  saved: readonly SavedSearch[];
  accounts: readonly MailAccount[];
  scope: string | null;
  hues: Readonly<Record<string, LabelColor>>;
  accountNames: Readonly<Record<string, string>>;
  outboxCount: number;
  pendingOps: number;
  snoozedCount: number | undefined;
  /** Conversations set aside (MV4-6), for the clear state's "3 set aside". */
  setAsideCount?: number;
  /** Set aside's reply boxes, from the page (null off its page or without the verb). */
  asideSlot?: V4AsideSlot | null;
  rows: readonly MailThreadRow[];
  /** The Outbox's rows say who and when themselves (MV4-7), by row id. */
  placeExtras?: Readonly<Record<string, MailRowExtras>> | null;
  win: ThreadWindow;
  loading: boolean;
  state: ReturnType<typeof mailListState>;
  list: V4List;
  sel: MailSelection;
  setSel: Dispatch<SetStateAction<MailSelection>>;
  fullOpen: boolean;
  setFullOpen: (open: boolean) => void;
  readNow: ReadonlySet<string>;
  self: ReadonlySet<string>;
  act: Act;
  keyFor: (id: MailKeyId) => string | undefined;
  onIntent?: (intent: MailKeyId, threadIds: string[]) => void;
  /** The reader slot holds something that isn't a conversation (a new email, Subscriptions). */
  readerTaken: boolean;
  /** Esc after the selection: the composer closes first, keeping the draft (§16). */
  closeComposer?: () => boolean;
  onCloseReaderSlot?: () => void;
  onOpenSubscriptions?: () => void;
  onRetryAccount?: (accountId: string) => void;
  /** First run's connect dialog, opened on the provider picked (MV4-13). */
  onConnect?: (provider: MailConnectProvider) => void;
  /** Today's empty state for a place (no account, an empty folder). */
  otherState: (
    state: Exclude<ReturnType<typeof mailListState>, { kind: "rows" } | { kind: "first_sync" }>,
  ) => ReactNode;
  /** The email slot: the v4 reader, told Full or Split, the order and the way back. */
  reader: (slot: V4ReaderSlot) => ReactNode;
  readerRef: MailV4CentreProps["readerRef"];
  /** The right card as the page draws it (the side panel's views). */
  right: ReactNode;
  /** Mail's own search (MV4-8), null while v4 is off. */
  search?: V4SearchBinding | null;
  children?: ReactNode;
};

/** The next snooze to come back and the next follow-up due, for a clear tab. */
function useClearNext(engine: MailEngine | null, on: boolean, version: unknown, nowMs: number) {
  const [next, setNext] = useState<{ ret: MailThreadRow | null; fu: MailThreadRow | null }>({
    ret: null,
    fu: null,
  });
  useEffect(() => {
    if (!engine || !on) return;
    let live = true;
    void Promise.all([
      engine.listThreads({ view: { kind: "snoozed" }, limit: 100 }),
      engine.listThreads({ view: { kind: "followups" }, limit: 100 }),
    ]).then(
      ([s, f]) => {
        const first = (
          rows: MailThreadRow[],
          at: (r: MailThreadRow) => number | null | undefined,
        ) => rows.filter((r) => at(r) != null).sort((a, b) => at(a)! - at(b)!)[0] ?? null;
        if (live)
          setNext({
            ret: first(s.rows, (r) => r.snoozedUntilMs),
            fu: first(f.rows, (r) => r.followUpAtMs),
          });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [engine, on, version]);
  const what = (r: MailThreadRow) => r.subject.replace(/^(re|fwd?):\s*/i, "");
  return {
    nextReturn: next.ret?.snoozedUntilMs
      ? { what: what(next.ret), when: soon(next.ret.snoozedUntilMs, nowMs) }
      : null,
    nextFollowUp: next.fu?.followUpAtMs
      ? { what: what(next.fu), when: soon(next.fu.followUpAtMs, nowMs) }
      : null,
  };
}

/** "Tomorrow 9:00", "Thu 14:00", "Thu" for a whole day; a past day by its date. */
function soon(ms: number, nowMs: number): string {
  const d = new Date(ms);
  const wholeDay = d.getHours() === 0 && d.getMinutes() === 0;
  if (ms < nowMs && !wholeDay) return formatRowTime(ms, nowMs);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const n = new Date(nowMs);
  const today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const days = Math.round((day - today) / 86_400_000);
  if (wholeDay) return days === 0 ? "Today" : days === 1 ? "Tomorrow" : upcomingDay(ms, nowMs);
  return days === 1 ? `Tomorrow ${clock(ms)}` : upcoming(ms, nowMs);
}

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Why an account's mail couldn't load, in a sentence. */
function failReason(lastError: string | null): string {
  if (!lastError || /answer|time ?out|timed out/i.test(lastError))
    return "Its server didn't answer.";
  return "Its server turned the connection down.";
}

/** The couldn't-load lines: one per failing account, or the read's own failure. */
function failLines(a: MailV4CentreArgs, shown: readonly MailAccount[]): ReactNode[] {
  const failing = shown.filter((x) => x.syncState === "error");
  if (failing.length === 0)
    return a.win.error
      ? [
          <V4CouldntLoad
            key="read"
            text="Mail couldn't load. Try again in a moment."
            onRetry={a.win.retry}
          />,
        ]
      : [];
  const retry = a.onRetryAccount;
  return failing.map((f) => (
    <V4CouldntLoad
      key={f.id}
      text={`${f.displayName || f.address}'s mail couldn't load. ${failReason(f.lastError)}`}
      onRetry={retry ? () => retry(f.id) : undefined}
    />
  ));
}

/** "Offline since 10:42. Done, Snooze and sends are saved … 2 waiting." */
function offlineText(shown: readonly MailAccount[], waiting: number): string {
  const since = Math.max(0, ...shown.map((x) => x.lastSyncedMs ?? 0));
  const head = since ? `Offline since ${clock(since)}.` : "Offline.";
  const tail = waiting ? ` ${waiting} waiting.` : "";
  return `${head} Done, Snooze and sends are saved and go out when you're back.${tail}`;
}

/** "Bringing in the last 90 days: 2,140 of 6,800" and how far it is. */
function firstSyncLine(syncing: readonly MailAccount[]): ReactNode {
  const done = syncing.reduce((n, x) => n + (x.firstSyncCounts?.done ?? 0), 0);
  const total = syncing.reduce((n, x) => n + (x.firstSyncCounts?.total ?? 0), 0);
  const fmt = (n: number) => n.toLocaleString("en-US");
  const counts = total > 0 ? `: ${fmt(done)} of ${fmt(total)}` : "";
  const progress = total > 0 ? done / total : (syncing[0]?.backfillProgress ?? null);
  return (
    <V4FirstSync key="sync" text={`Bringing in the last 90 days${counts}`} progress={progress} />
  );
}

/** The lines under the header: couldn't load, offline, the first sync. */
function headLines(a: MailV4CentreArgs): ReactNode {
  const shown = a.scope ? a.accounts.filter((x) => x.id === a.scope) : a.accounts;
  const out = failLines(a, shown);
  if (shown.length > 0 && shown.every((x) => x.syncState === "offline"))
    out.push(<V4Offline key="offline" text={offlineText(shown, a.outboxCount + a.pendingOps)} />);
  const syncing = shown.filter((x) => x.syncState === "first_sync");
  if (syncing.length > 0) out.push(firstSyncLine(syncing));
  return out;
}

/** "6 conversations from Northwind Studio aren't shown until it loads." */
function unavailableNote(a: MailV4CentreArgs): string | null {
  const parts = a.win.unavailable.filter((u) => u.count > 0);
  if (parts.length === 0) return null;
  const name = (id: string) => a.accountNames[id] ?? "one account";
  return parts
    .map(
      (u) =>
        `${u.count} conversation${u.count === 1 ? "" : "s"} from ${name(u.accountId)} ${u.count === 1 ? "isn't" : "aren't"} shown until it loads.`,
    )
    .join(" ");
}

/** A failed read is never "clear" (REPLAN §5.8): the line says so above no rows. */
function readFailed(a: MailV4CentreArgs): boolean {
  if (a.win.error || a.win.unavailable.length > 0) return true;
  return a.accounts.some((x) => x.syncState === "error");
}

/** What a clear tab names: the tab in Tabs, else the Inbox. */
function clearLabel(a: MailV4CentreArgs): string {
  if (a.display.inbox !== "tabs") return "Inbox";
  return a.state.kind === "tab_clear" ? a.state.tabLabel : "Personal";
}

/** No account yet (MV4-13): first run once the store has loaded, never before (a person
 *  with accounts would see it flash). */
function firstRunBody(a: MailV4CentreArgs): V4CentreBody | null {
  if (a.accounts.length > 0 || a.state.kind !== "no_accounts") return null;
  if (a.store.getState().counts === null) return { kind: "loading" };
  return { kind: "first", node: <V4FirstRunPage store={a.store} onConnect={a.onConnect} /> };
}

function body(
  a: MailV4CentreArgs,
  clear: ReturnType<typeof useClearNext>,
  place: V4PlaceKey | null,
): V4CentreBody {
  const syncing = a.accounts.some((x) => x.syncState === "first_sync");
  if (a.rows.length > 0) return { kind: "rows", arriving: syncing };
  if (a.loading || syncing) return { kind: "loading" };
  if (readFailed(a)) return { kind: "rows" };
  const st = a.state;
  if (st.kind === "rows" || st.kind === "first_sync") return { kind: "rows" };
  // Each place has its own empty line (2a:places-empty, MV4-9).
  if (place && st.kind !== "no_accounts")
    return { kind: "other", node: <V4PlaceEmpty place={place} /> };
  if (st.kind === "no_accounts" || !a.tabbed) return { kind: "other", node: a.otherState(st) };
  const tabbed = a.display.inbox === "tabs";
  const facts = {
    label: clearLabel(a),
    setAside: a.setAsideCount ?? null,
    snoozed: a.snoozedCount ?? null,
    tabbed,
  };
  return { kind: "clear", facts: { ...facts, ...clear } };
}

/** First run before everything else, then the list's own states. */
function centreBody(
  a: MailV4CentreArgs,
  clear: ReturnType<typeof useClearNext>,
  place: V4PlaceKey | null,
): V4CentreBody {
  return firstRunBody(a) ?? body(a, clear, place);
}

/** The right card floats over the reader (a window under 1200 px, opened by its toggle). */
const rightOverlayShown = () =>
  typeof document !== "undefined" &&
  !!document.querySelector('aside[data-side="right"][data-rail-mode="overlay"]');

/** The list's name: Inbox, a smart place by its name (the Outbox, Snoozed: never
 *  "this view"), else the folder's. */
function placeTitle(a: MailV4CentreArgs): string {
  if (a.tabbed) return "Inbox";
  return SMART_VIEW_NAMES[a.view.kind] ?? a.folderName;
}

/** The accounts an Archive shows: the scoped one, the folder's, else all of them. */
function archiveAccounts(a: MailV4CentreArgs): readonly MailAccount[] {
  const view = a.view;
  if (view.kind === "mailbox") {
    const owner = Object.values(a.mailboxes ?? {})
      .flat()
      .find((b) => b.id === view.mailboxId)?.accountId;
    return a.accounts.filter((x) => x.id === owner);
  }
  return a.scope ? a.accounts.filter((x) => x.id === a.scope) : a.accounts;
}

/** The end of an account's Archive (AC60), once the list has no more to read. */
function archiveFooter(a: MailV4CentreArgs, place: V4PlaceKey | null, nowMs: number): ReactNode {
  if (place !== "archive" || a.win.hasMore || a.rows.length === 0) return null;
  const engine = a.engine;
  const load = engine?.backfill;
  return (
    <V4ArchiveHistory
      accounts={archiveAccounts(a)}
      nowMs={nowMs}
      onLoadMore={load ? (id) => void load.call(engine, id).catch(() => {}) : undefined}
    />
  );
}

/** The place the list shows outside the Inbox (MV4-9), null in the Inbox. */
function centrePlace(a: MailV4CentreArgs): V4PlaceKey | null {
  return a.enabled && !a.tabbed ? v4PlaceKey(a.view, a.mailboxes) : null;
}

function centreTitle(a: MailV4CentreArgs, place: V4PlaceKey | null): string {
  return v4PlaceTitle(place, a.folderName) ?? placeTitle(a);
}

/** A place's own row actions: Send again (Sent's chip), and y and b deciding a new sender
 *  only in New senders (§16). */
function placeActions(a: MailV4CentreArgs, place: V4PlaceKey | null) {
  const screen = place === "new_senders";
  return {
    sendAgain: requestSendAgain,
    allow: screen ? (id: string) => a.onIntent?.("email.allow", [id]) : undefined,
    block: screen ? (id: string) => a.onIntent?.("email.block", [id]) : undefined,
  };
}

/** Set aside only where the engine has it (MV4-6): the real engine leaves it out quietly. */
function asideIntent(a: MailV4CentreArgs): ((ids: string[]) => void) | undefined {
  if (!a.engine?.setAside) return undefined;
  return (ids) => a.onIntent?.("email.set-aside", ids);
}

/** The bar's several-selected verbs; each reads the latest picks itself. */
function selectionVerbs(a: MailV4CentreArgs, targets: () => string[]) {
  const firstPicked = () => a.rows.find((r) => r.threadId === targets()[0]);
  const setAside = asideIntent(a);
  return {
    done: () => void a.act("done", targets()),
    snooze: () => a.onIntent?.("email.snooze", targets()),
    setAside: setAside ? () => setAside(targets()) : undefined,
    tasks: () => a.onIntent?.("email.convert", targets()),
    move: () => a.onIntent?.("email.move", targets()),
    unread: () => void a.act(firstPicked()?.unread ? "mark_read" : "mark_unread", targets()),
    pin: () => void a.act(firstPicked()?.pinned ? "unpin" : "pin", targets()),
    remove: () => void a.act("delete", targets()),
    spam: () => void a.act("spam", targets()),
    clear: () => a.setSel((s) => ({ ...s, picked: [] })),
  };
}

/** The agents line (MV4-11) tops the Inbox's own list: not a place, a search or a group. */
function inboxShown(a: MailV4CentreArgs): boolean {
  const v = a.view;
  return v.kind === "unified" && v.role === "inbox" && !a.list.group && !a.search?.search.open;
}

/** Set aside's page and its mode row (MV4-6); a new email opened there takes the centre
 *  until it closes. */
function useCentreAside(a: MailV4CentreArgs, nowMs: number, mac: boolean) {
  const aside = useSetAsidePage({
    enabled: a.enabled && a.view.kind === "set_aside",
    slot: a.asideSlot ?? null,
    rows: a.rows,
    loading: a.loading,
    sel: a.sel,
    setSel: a.setSel,
    act: (kind, ids) => a.act(kind, ids),
    onIntent: a.onIntent,
    density: a.display.density,
    nowMs,
    mac,
  });
  return { ...aside, page: a.readerTaken ? null : aside.page };
}

/** The account ring shows only where the list mixes two or more accounts, as the
 *  frames draw it: the Inbox with Home's mail beside Northwind's rings every row;
 *  an Outbox, Sent or a search from one account draws plain avatars. */
export function mixedAccounts(rows: readonly MailThreadRow[]): boolean {
  const first = rows[0]?.accountId;
  return rows.some((r) => r.accountId !== first);
}

export function useMailV4Centre(a: MailV4CentreArgs) {
  const nowMs = a.now();
  const fixtureExtras = useRowExtras(nowMs, a.enabled);
  // Each place's rows say their own things (MV4-9): "To Sam Oduya", "Back tomorrow 9:00".
  const place = centrePlace(a);
  const minute = Math.floor(nowMs / 60_000);
  const own = useMemo(
    () => v4PlaceExtras(place, a.rows, nowMs),
    // The words change only with the minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [place, a.rows, minute],
  );
  const extras = useMemo(
    () => mergeExtras(mergeExtras(fixtureExtras, a.placeExtras ?? {}), own),
    [fixtureExtras, a.placeExtras, own],
  );
  const companyOf = useCompanies(a.enabled);
  const dragging = useV4Drag() !== null;
  const { userId } = useAuth();
  const full = a.display.layout === "full";
  const panel = useMailStore((s) => s.panel, a.store);
  const clearOn = a.enabled && a.tabbed && a.rows.length === 0 && !a.loading;
  const clear = useClearNext(a.engine, clearOn, a.win.rows.length, nowMs);
  const mac = isMacPlatform();
  // Outbox emails and files aren't conversations: x and ⌘A never pick them (MV4-7, MV4-8).
  const picks = a.sel.picked.filter((id) => !isStillRowId(id));
  const picked = new Set(picks);
  const targets = () =>
    a.sel.picked.length > 0 ? [...a.sel.picked] : a.sel.cursor ? [a.sel.cursor] : [];

  // Full: an emptied list or a cleared cursor closes the open email.
  useEffect(() => {
    if (a.enabled && a.fullOpen && !a.sel.cursor && !a.readerTaken) a.setFullOpen(false);
  });

  const open = (id: string) => {
    const g = a.list.groupAt(id);
    if (g && !a.list.group) {
      a.list.openGroup(g.key);
      a.setSel({ ...EMPTY_SELECTION, cursor: g.rows[0]!.threadId });
      return;
    }
    a.setSel((s) => ({ ...s, cursor: id, picked: [] }));
    if (full) a.setFullOpen(true);
  };

  const removeTab = (def: V4TabDef) => {
    if (!def.search) return;
    const search = def.search;
    setSearchTab(search, false);
    const restore = () => setSearchTab(search, true);
    // ⌘Z (the shell's undo) puts the tab back while this toast is the latest action.
    rememberTabUndo(restore);
    undoToast(`Removed the ${def.label} tab`, {
      onUndo: () => {
        forgetTabUndo();
        restore();
      },
      undoKey: keyText("⌘Z", mac),
      id: MAIL_TRIAGE_TOAST,
      className: KEYED_TOAST,
    });
  };

  const setAsideIds = asideIntent(a);
  useV4SelectionMode(a.enabled ? picks.length : 0, selectionVerbs(a, targets), mac);
  const aside = useCentreAside(a, nowMs, mac);
  const agents = useV4Agents({ enabled: a.enabled, engine: a.engine, nowMs, inbox: inboxShown(a) });

  const title = centreTitle(a, place);
  const openedGroup = a.list.group;
  const searchTabs = a.v4Tabs.all.filter((t) => t.search);
  const centre: MailV4CentreProps = {
    title,
    display: a.display,
    onDisplay: a.setDisplay,
    tabs:
      a.tabbed && a.display.inbox === "tabs"
        ? {
            shown: a.v4Tabs.shown,
            current: a.tab,
            candidates: a.saved.filter((s) => !searchTabs.some((t) => t.search?.id === s.id)),
            searchTabCount: searchTabs.length,
            onSelect: a.switchTab,
            onRemove: removeTab,
            onAdd: (s) => setSearchTab(s, true),
            onManageSubscriptions: a.onOpenSubscriptions,
          }
        : null,
    layout: a.list.layout,
    items: a.list.items,
    cards: a.list.cards,
    ctx: {
      cursor: a.sel.cursor,
      picked,
      density: a.display.density,
      nowMs,
      self: a.self,
      hues: mixedAccounts(a.rows) && a.scope === null ? a.hues : null,
      accountNames: a.accountNames,
      extras,
      readNow: a.readNow,
      actions: {
        open,
        togglePick: (id) => a.setSel((s) => togglePick(s, id)),
        pickRange: (id) => a.setSel((s) => pickRange(a.list.ids, s, id)),
        done: (ids) => void a.act("done", ids, undefined, { teach: a.keyFor("email.archive") }),
        snooze: (ids) => a.onIntent?.("email.snooze", ids),
        setAside: setAsideIds,
        task: (ids) => a.onIntent?.("email.convert", ids),
        ...dragActions(a.rows, picks),
        ...placeActions(a, place),
      },
    },
    onDoneAll: (ids) => void a.act("done", ids),
    onUnfold: a.list.unfold,
    onNearEnd: a.win.loadMore,
    group: openedGroup
      ? {
          row: openedGroup,
          backLabel:
            a.v4Tabs.all.find(
              (t) => t.tab.kind === a.tab.kind && t.tab.customTabId === a.tab.customTabId,
            )?.label ?? title,
          onBack: () => a.list.openGroup(null),
          onUngroup: () => {
            ungroupFor(userId, openedGroup.key);
            a.list.openGroup(null);
          },
          onGroupDomain: () => {
            groupDomainFor(userId, openedGroup.email);
            a.list.openGroup(null);
          },
          onOpenSettings: () => dispatchOpenSettings({ section: "mail" }),
        }
      : null,
    body: centreBody(a, clear, place),
    lines: (
      <>
        {headLines(a)}
        {agents.line}
        <V4PlaceLine place={place} />
      </>
    ),
    footer: archiveFooter(a, place, nowMs),
    note: unavailableNote(a),
    readerOpen: a.fullOpen || a.readerTaken,
    backLabel: title,
    // An open email has its own Back on its toolbar (MV4-3); Subscriptions keeps this row.
    canBack: a.readerTaken && !!a.onCloseReaderSlot,
    onBack: () => {
      if (a.readerTaken) a.onCloseReaderSlot?.();
      a.setFullOpen(false);
    },
    reader: () =>
      a.reader({
        full,
        ids: a.list.ids,
        // "Inbox" from Personal and the other layouts; a tab's name from its tab.
        backLabel: a.list.group
          ? a.list.group.name
          : a.tabbed && a.display.inbox === "tabs" && a.tab.kind !== "personal"
            ? (a.v4Tabs.all.find(
                (t) => t.tab.kind === a.tab.kind && t.tab.customTabId === a.tab.customTabId,
              )?.label ?? title)
            : title,
        onBack: () => a.setFullOpen(false),
        go: (id) => a.setSel((s) => ({ ...s, cursor: id, picked: [] })),
      }),
    readerRef: a.readerRef,
    aside: aside.page,
    search: a.search
      ? v4SearchSlot({
          binding: a.search,
          engine: a.engine,
          saved: a.saved,
          accounts: a.accounts,
          scope: a.scope,
          accountNames: a.accountNames,
          items: a.list.items,
          density: a.display.density,
          nowMs,
          cursor: a.sel.cursor,
          open,
        })
      : null,
    children: (
      <>
        {a.children}
        {agents.sheet}
      </>
    ),
  };

  const pickedRows = a.rows.filter((r) => picked.has(r.threadId));
  // While rows are dragged the email's card shows its "Drop to link" targets (MV4-10).
  const right =
    picks.length >= 2 && !dragging ? (
      <div className="flex h-full min-h-0 flex-col" data-mail-panel="selection">
        <RightPanel
          module="email"
          viewDefs={emailV4PanelViews}
          title={`${picks.length} selected`}
          activeId={panel ?? "contact"}
          onChange={(id) => showMailPanel(a.store, id as MailPanelView)}
          views={Object.fromEntries(
            MAIL_V4_PANEL_ORDER.map((id) => [
              id,
              () => (
                <V4SelectionSummary count={picks.length} rows={pickedRows} companyOf={companyOf} />
              ),
            ]),
          )}
        />
      </div>
    ) : (
      a.right
    );

  /** The v4 keys the shell's handlers ask first (none while v4 is off). */
  const keys = !a.enabled
    ? {}
    : {
        /** Today's newsletter folds are off in v4 (`open` handles grouped senders). */
        expandAt: (): false => false,
        /** Enter: in Full the email opens in place of the list; a grouped sender opens its list. */
        open: (): false | undefined => {
          if (a.view.kind === "set_aside") return aside.open();
          const g = a.list.groupAt(a.sel.cursor);
          if (g && !a.list.group) {
            open(g.rows[0]!.threadId);
            return undefined;
          }
          if (!full || !a.sel.cursor) return false;
          a.setFullOpen(true);
          return undefined;
        },
        /** Esc after the picks: the open email, then an opened group, then Subscriptions. */
        escape: (event?: KeyboardEvent): false | undefined => {
          // A menu or sheet took this Esc first (Radix marks it handled): nothing else closes.
          if (event?.defaultPrevented) return undefined;
          // Set aside: Esc leaves the mode (the selected card), keeping its reply.
          if (!a.readerTaken && a.view.kind === "set_aside") return aside.escape();
          // Only a composer on screen: Full with the list showing hides the reader's reply.
          const readerShown = !full || a.fullOpen || a.readerTaken;
          if (readerShown && a.closeComposer?.()) return undefined;
          // Then the panel shown over the reader in a narrow window (§16's Esc order).
          if (rightOverlayShown() && a.store.getState().panel !== null) {
            toggleMailPanel(a.store);
            return undefined;
          }
          if (full && a.fullOpen) {
            a.setFullOpen(false);
            return undefined;
          }
          // Then Mail's search: the place and selection you came from come back (MV4-8).
          if (a.search?.search.open) {
            a.search.close();
            return undefined;
          }
          if (a.readerTaken && a.onCloseReaderSlot) {
            a.onCloseReaderSlot();
            return undefined;
          }
          if (a.list.group) {
            a.list.openGroup(null);
            return undefined;
          }
          return false;
        },
        /** `/`: Mail's own search, its field ready to type in (MV4-8). */
        search: (): false | undefined => {
          if (!a.search) return false;
          a.search.open();
          return undefined;
        },
        /** ⇧E: "Done all" in the opened group or the cursor's section; else Not done. */
        doneAll: (): false | undefined => {
          const ids = a.list.group
            ? a.list.group.rows.map((r) => r.threadId)
            : (() => {
                const head: V4Item | null = sectionOf(a.list.items, a.sel.cursor);
                return head?.kind === "head"
                  ? head.ids
                  : a.list.cards?.find((c) => c.ids.includes(a.sel.cursor ?? ""))?.ids;
              })();
          if (!ids || ids.length === 0) return false;
          void a.act("done", ids);
          return undefined;
        },
      };

  return { centre, right, keys };
}

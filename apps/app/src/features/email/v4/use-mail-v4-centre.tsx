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
  useRef,
  useState,
} from "react";

import { RightPanel } from "@/components/app/right-panel";
import type { LabelColor } from "@/components/tag-colors";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import { mailViewKey } from "@/lib/runtime.types";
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
import { MAIL_V4_PANEL_ORDER, showMailPanel } from "../panels/side-panel";
import type { SavedSearch } from "../search/palette";
import { EMPTY_SELECTION, type MailSelection, pickRange, togglePicks } from "../shell/selection";
import type { ThreadWindow } from "../shell/use-thread-window";
import type { MailPanelView, MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import { formatRowTime, upcoming, upcomingDay } from "../ui/mail-row-model";
import { MAIL_TRIAGE_TOAST, scopedInboxView, SMART_VIEW_NAMES } from "../ui/mail-shell-parts";
import type { MailConnectProvider, mailListState } from "../ui/mail-states";
import { KEYED_TOAST } from "../ui/mail-toast";
import type { MailDisplay } from "./display";
import { useDoneOlder } from "./done-older";
import { dragActions } from "./drag-actions";
import { useV4Drag } from "./drag-state";
import { V4FirstRunPage } from "./first-run";
import { groupDomainFor, ungroupFor } from "./grouped-senders";
import { centreKeys } from "./keys-centre";
import { keyText } from "./keys-platform";
import type { MailRowExtras } from "./list-model";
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
import { sectionUnread, withCardUnread, withSectionUnread } from "./section-counts";
import { useV4SelectionMode, V4SelectionSummary } from "./selection";
import { requestSendAgain } from "./send-again";
import { useSuggestedFollowUps } from "./suggested-followups";
import { useUnreadOnly } from "./unread-filter";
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
  /** The place's one note above its rows: the Outbox's "Sends while Moduo is open on
   *  this computer" (D11). */
  placeNote?: string | null;
  win: ThreadWindow;
  loading: boolean;
  state: ReturnType<typeof mailListState>;
  list: V4List;
  sel: MailSelection;
  setSel: Dispatch<SetStateAction<MailSelection>>;
  fullOpen: boolean;
  setFullOpen: (open: boolean) => void;
  readNow: ReadonlySet<string>;
  /** Drops opened-just-now reads still waiting to go (`u` right after opening). */
  forgetRead?: (ids: readonly string[]) => void;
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
  const shown = shownAccounts(a);
  const out = failLines(a, shown);
  if (shown.length > 0 && shown.every((x) => x.syncState === "offline"))
    out.push(<V4Offline key="offline" text={offlineText(shown, a.outboxCount + a.pendingOps)} />);
  const syncing = shown.filter((x) => x.syncState === "first_sync");
  if (syncing.length > 0) out.push(firstSyncLine(syncing));
  return out;
}

/** "6 conversations from Northwind Studio aren't shown until it loads." */
function unavailableNote(a: MailV4CentreArgs): string | null {
  const shown = shownAccounts(a);
  const parts = a.win.unavailable.filter(
    (u) => u.count > 0 && shown.some((x) => x.id === u.accountId),
  );
  if (parts.length === 0) return null;
  const name = (id: string) => a.accountNames[id] ?? "one account";
  return parts
    .map(
      (u) =>
        `${u.count} conversation${u.count === 1 ? "" : "s"} from ${name(u.accountId)} ${u.count === 1 ? "isn't" : "aren't"} shown until it loads.`,
    )
    .join(" ");
}

/** A failed read is never "clear" (REPLAN §5.8): the line says so above no rows. Only the
 *  accounts this place shows count: one failing account never blanks another's folder. */
function readFailed(a: MailV4CentreArgs): boolean {
  if (!readsAccounts(a)) return false;
  if (a.win.error) return true;
  const shown = shownAccounts(a);
  if (a.win.unavailable.some((u) => shown.some((x) => x.id === u.accountId))) return true;
  return shown.some((x) => x.syncState === "error");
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
  footer: ReactNode,
): V4CentreBody {
  const syncing = readsAccounts(a) && shownAccounts(a).some((x) => x.syncState === "first_sync");
  if (a.rows.length > 0) return { kind: "rows", arriving: syncing };
  if (a.loading || syncing) return { kind: "loading" };
  if (readFailed(a)) return { kind: "rows" };
  const st = a.state;
  if (st.kind === "rows" || st.kind === "first_sync") return { kind: "rows" };
  // Each place has its own empty line (2a:places-empty, MV4-9).
  // An empty Archive still says what isn't on this computer yet (L15).
  if (place && st.kind !== "no_accounts")
    return {
      kind: "other",
      node: (
        <div className="flex max-h-full w-full flex-col overflow-y-auto">
          <V4PlaceEmpty place={place} />
          {footer}
        </div>
      ),
    };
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
  footer: ReactNode,
): V4CentreBody {
  return firstRunBody(a) ?? body(a, clear, place, footer);
}

/** The list's name: Inbox, a smart place by its name (the Outbox, Snoozed: never
 *  "this view"), else the folder's. */
function placeTitle(a: MailV4CentreArgs): string {
  if (a.tabbed) return "Inbox";
  return SMART_VIEW_NAMES[a.view.kind] ?? a.folderName;
}

/** The Outbox (the compose port's sends) and Recently seen (this computer's list) aren't an
 *  account's read: a failing or syncing account never blanks their empty line. */
const readsAccounts = (a: MailV4CentreArgs) => a.view.kind !== "outbox" && a.view.kind !== "recent";

/** The accounts a place shows: the scoped one, the folder's, else all of them. */
function shownAccounts(a: MailV4CentreArgs): readonly MailAccount[] {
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
  if (place !== "archive" || a.win.hasMore) return null;
  const engine = a.engine;
  const load = engine?.backfill;
  return (
    <V4ArchiveHistory
      accounts={shownAccounts(a)}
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
    unread: () => {
      const first = firstPicked();
      // Opened just now reads as read; its waiting read would undo the unread (L18).
      const on = !!first?.unread && !a.readNow.has(first.threadId);
      if (!on) a.forgetRead?.(targets());
      void a.act(on ? "mark_read" : "mark_unread", targets());
    },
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

/** Full with an email open: the list isn't drawn, so j/k near its end read the next page
 *  (L8). Once per length: repeat asks would each widen the window by another page. */
function useLoadNearCursor(a: MailV4CentreArgs, full: boolean) {
  const asked = useRef(-1);
  const { ids } = a.list;
  const at = a.sel.cursor ? ids.indexOf(a.sel.cursor) : -1;
  const hidden = a.enabled && full && a.fullOpen;
  const { loadMore } = a.win;
  useEffect(() => {
    // The list on screen pages itself; the next time it hides, ask afresh (another tab
    // or place starts at 200 rows too).
    if (!hidden) asked.current = -1;
    if (!hidden || at < 0 || at < ids.length - NEAR_END_ROWS) return;
    if (asked.current === ids.length) return;
    asked.current = ids.length;
    loadMore();
  }, [hidden, at, ids.length, loadMore]);
}

/** Within this many rows of the loaded end, the next page is read. */
const NEAR_END_ROWS = 20;

/** Unread only (Mike's list 13) filters the loaded rows: while it leaves fewer than a
 *  screenful, the next page is read, once per length, up to UNREAD_MAX_PAGES more pages
 *  (never the whole mailbox into memory). Returns whether it stopped there. */
function useUnreadPaging(a: MailV4CentreArgs): boolean {
  const on = useUnreadOnly() && a.enabled && a.list.layout !== "place";
  const asked = useRef(-1);
  const pages = useRef(0);
  const [capped, setCapped] = useState(false);
  const shown = a.list.ids.length;
  const loaded = a.rows.length;
  const { loadMore, hasMore } = a.win;
  useEffect(() => {
    if (!on) {
      asked.current = -1;
      pages.current = 0;
      setCapped(false);
      return;
    }
    if (!hasMore || shown >= UNREAD_FILL_ROWS || asked.current === loaded) return;
    if (pages.current >= UNREAD_MAX_PAGES) {
      setCapped(true);
      return;
    }
    asked.current = loaded;
    pages.current += 1;
    loadMore();
  }, [on, hasMore, shown, loaded, loadMore]);
  return on && capped;
}

/** Unread only stopped reading: "Nothing unread" then says how far it looked. */
function unreadEnd(a: MailV4CentreArgs, capped: boolean) {
  return {
    listHasMore: a.win.hasMore && !capped,
    unreadLooked: capped ? a.rows.length : null,
  };
}

const UNREAD_FILL_ROWS = 30;
const UNREAD_MAX_PAGES = 10;

/** Sections' and Cards' unread numbers from the engine's counts (L3), null elsewhere. */
function useSectionUnread(a: MailV4CentreArgs) {
  const counts = useMailStore((s) => s.counts, a.store);
  const inbox = a.enabled && a.tabbed && a.display.inbox !== "tabs" && a.display.inbox !== "simple";
  const boxes = (a.mailboxes ?? {}) as Record<string, MailMailbox[]>;
  const view = scopedInboxView(boxes, a.scope) ?? INBOX;
  const key = mailViewKey(view);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (inbox ? sectionUnread(counts, view) : null), [inbox, counts, key]);
}

const INBOX: MailView = { kind: "unified", role: "inbox" };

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
  // A folded grouped sender's row stands for all its conversations, as its hover does (L6);
  // in Full with one of them open, the open one is what's acted on.
  const targets = () => {
    const t = a.sel.picked.length > 0 ? [...a.sel.picked] : a.sel.cursor ? [a.sel.cursor] : [];
    return a.fullOpen ? t : a.list.expand(t);
  };
  /** Leaves an opened group, the cursor back on its row in the list (L9). */
  const leaveGroup = () => {
    const lead = a.list.group?.rows[0]?.threadId;
    a.list.openGroup(null);
    if (lead) a.setSel((s) => ({ ...s, cursor: lead }));
  };
  useLoadNearCursor(a, full);
  const unreadCapped = useUnreadPaging(a);
  const unread = useSectionUnread(a);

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
  const older = useDoneOlder(a, inboxShown(a), userId);

  const title = centreTitle(a, place);
  const suggested = useSuggestedFollowUps({
    enabled: a.enabled && place === "followups",
    engine: a.engine,
    userId,
    nowMs,
    version: a.rows.map((r) => r.threadId).join(),
    onRemind: (id) => a.onIntent?.("email.remind", [id]),
  });
  const footer = archiveFooter(a, place, nowMs) ?? suggested;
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
    items: withSectionUnread(a.list.items, unread),
    cards: withCardUnread(a.list.cards, unread),
    ctx: {
      cursor: a.sel.cursor,
      picked,
      density: a.display.density,
      nowMs,
      self: a.self,
      // Rings whenever two or more accounts are connected, in every list (call 140), so
      // they never pop in mid-scroll when a later page brings another account's mail.
      hues: a.accounts.length >= 2 ? a.hues : null,
      accountNames: a.accountNames,
      extras,
      readNow: a.readNow,
      actions: {
        open,
        togglePick: (id) => a.setSel((s) => togglePicks(s, id, a.list.expand([id]))),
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
    onManageSubscriptions: a.onOpenSubscriptions,
    onNearEnd: a.win.loadMore,
    ...unreadEnd(a, unreadCapped),
    group: openedGroup
      ? {
          row: openedGroup,
          backLabel:
            a.v4Tabs.all.find(
              (t) => t.tab.kind === a.tab.kind && t.tab.customTabId === a.tab.customTabId,
            )?.label ?? title,
          onBack: leaveGroup,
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
    body: centreBody(a, clear, place, footer),
    lines: (
      <>
        {headLines(a)}
        {agents.line}
        {older.offer}
        <V4PlaceLine place={place} note={a.placeNote} />
      </>
    ),
    footer,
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
        // Split has Back only on an Outbox email (call 143): it closes the email there.
        onBack: () =>
          full ? a.setFullOpen(false) : a.setSel((s) => ({ ...s, cursor: null, picked: [] })),
        go: (id) => a.setSel((s) => ({ ...s, cursor: id, picked: [] })),
      }),
    readerRef: a.readerRef,
    aside: aside.page,
    inboxMenu: older.menu,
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

  const keys = centreKeys(a, { full, open, leaveGroup, aside });

  return { centre, right, keys };
}

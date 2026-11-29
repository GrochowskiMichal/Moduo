// The rebuilt Mail shell (MR-9): rail, split tabs, the virtualized list and a
// reader slot, all on the mail store (decision 11). Keys come from the
// registry (AC42); every removal auto-advances (AC14); multi-select acts as
// one undoable action (AC13); failures sit in the failed-actions bar (AC12).

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { LABEL_COLORS, type LabelColor } from "@/components/tag-colors";
import { isMacPlatform, useChordPending } from "@/lib/hotkeys/use-app-hotkeys";
import { getRuntime } from "@/lib/runtime";
import { mailViewKey } from "@/lib/runtime.types";
import type {
  MailAsideOp,
  MailOpInput,
  MailTab,
  MailThreadRow,
  MailView,
} from "@/lib/runtime.types.mail-engine";

import { dispatchOpenSettings } from "../../settings/settings-events";
import { createBulkCommands, type ZeroAge } from "../commands/bulk";
import { createMailCommands } from "../commands/triage";
import type { MailDensity } from "../engine/behavior";
import { useSavedSearches } from "../hooks/use-saved-searches";
import { mailKeyHint, type MailKeyId, V4_ONLY_KEYS } from "../keys";
import { panelForKey, showMailPanel, toggleMailPanel } from "../panels/side-panel";
import { cyclePane, focusIn } from "../shell/panes";
import { useReadOnOpen } from "../shell/read-on-open";
import {
  advanceAfterRemoval,
  allThreadIds,
  EMPTY_SELECTION,
  type MailSelection,
  pickAll,
  targets,
  togglePick,
} from "../shell/selection";
import type { LinkedKindsRead } from "../shell/use-linked-kinds";
import { useListGroups } from "../shell/use-list-groups";
import { type MailStore, mailStore, type MailUndoEntry } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import type { MailLeftPanelProps } from "../v4/mail-left-panel";
import { MailV4Centre } from "../v4/mail-v4-centre";
import { backfillHandlers, MailV4Frame } from "../v4/mail-v4-frame";
import { forgetTabUndo, undoTabRemoval } from "../v4/saved-tabs";
import { useMailV4Centre } from "../v4/use-mail-v4-centre";
import { useShellList, useShellOpen } from "../v4/use-shell-v4";
import type { V4AsideSlot } from "../v4/use-v4-aside";
import type { V4OutboxState } from "../v4/use-v4-outbox";
import type { V4ReaderSlot } from "../v4/use-v4-reader";
import {
  isStillRowId,
  searchRowsOr,
  searchTabbed,
  useV4Search,
  useV4SearchBinding,
} from "../v4/use-v4-search";
import { MailHintLine, restHint } from "./hint-line";
import type { MailBulkAction } from "./mail-bulk-reader";
import { MailLegendDialog } from "./mail-legend-dialog";
import { MailRail } from "./mail-rail";
import type { MailRowActions } from "./mail-row";
import { rowPlace } from "./mail-row-model";
import {
  MAIL_TRIAGE_TOAST,
  MailListBody,
  otherTabsWithUnread,
  PlaceHeading,
  ReaderSlot,
  scopedInboxView,
  showTriageToast,
  useAccountMailboxes,
  viewFolderName,
} from "./mail-shell-parts";
import {
  type MailConnectProvider,
  mailListState,
  MailListStateView,
  MailNextTabs,
} from "./mail-states";
import { cycleTab, MailTabs, sameTab } from "./mail-tabs";
import { decideNewSender, NewSendersPanel } from "./new-senders-panel";
import { useRailViewCounts } from "./rail-counts";
import { humaniseError } from "./system-copy";
import { MailSystemLines } from "./system-lines";
import { MailThreadList } from "./thread-list";
import { useFailedAccounts } from "./use-failed-accounts";
import { useMailShellKeys } from "./use-mail-shell-keys";

/** What the shell's `act` applies: an op, or Mail v4's Set aside and back (MV4-6). */
export type MailActKind = MailOpInput["kind"] | MailAsideOp;

/** Ops that take a thread out of the current list (auto-advance after them). */
const REMOVES = new Set<MailActKind>([
  "done",
  "undone",
  "delete",
  "snooze",
  "spam",
  "move",
  "set_aside",
  "unset_aside",
]);

const selEngine = (s: { engine: unknown }) => s.engine;
const selOutbox = (s: ReturnType<MailStore["getState"]>) => s.counts?.outbox ?? 0;
const selPending = (s: ReturnType<MailStore["getState"]>) => s.counts?.pendingOps ?? 0;

const INBOX: MailView = { kind: "unified", role: "inbox" };

const openMailSettings = () => dispatchOpenSettings({ section: "mail" });

/** Bulk reader buttons, each the same as its key (spec §6). */
const BULK_INTENTS: Record<Exclude<MailBulkAction, "done" | "delete">, MailKeyId> = {
  snooze: "email.snooze",
  task: "email.convert",
  move: "email.move",
};

export { MAIL_TRIAGE_TOAST } from "./mail-shell-parts";

/** Set aside is a place in Mail v4 on an engine that has the verb (MV4-6). */
const asidePlace = (v4: boolean, engine: { setAside?: unknown } | null) => v4 && !!engine?.setAside;

/** v4's Outbox reads the compose port (MV4-7): its rows and words while it shows, and
 *  the left panel's place (failed sends included) whenever v4 is on. */
function outboxFor(v4: boolean, box: V4OutboxState | null, view: MailView) {
  const on = v4 && box !== null;
  const shown = on && view.kind === "outbox";
  return {
    rows: shown ? box : null,
    extras: shown ? box.extras : null,
    places: on ? { outboxCount: box.place.count, outboxFailed: box.place.failed } : {},
  };
}

/** Today's list knows two densities: v4's Dense reads as Compact there. */
const oneLineDensity = (d: MailDensity) => (d === "dense" ? "compact" : d);

/** `quiet`: no result toast (Send & Done: the undo-send toast speaks for it).
 *  `teach`: the key a pointer action could have used, said in the toast. */
export type MailActOptions = { quiet?: boolean; teach?: string };

/** What the page drives from outside the shell: pickers that finish an action
 * (snooze, move) go through `act` so they auto-advance like Done (AC14). */
export type MailShellApi = {
  /** Applies an op as one undoable action; answers with its undo entry (null if refused). */
  act(
    kind: MailActKind,
    threadIds: string[],
    args?: MailOpInput["args"],
    opts?: MailActOptions,
  ): Promise<MailUndoEntry | null>;
  /** Undoes that entry and selects and opens the first thread it restored. */
  undo(entry: MailUndoEntry): Promise<void>;
  /** The loaded row for a thread, when it is in the current window. */
  row(threadId: string): MailThreadRow | null;
  /** Selects and opens a thread. */
  open(threadId: string): void;
  /** Mail v4: opens Mail's search (on `query`, run at once). */
  search(query?: string): void;
};

export type MailShellProps = {
  store?: MailStore;
  now?: () => number;
  density?: MailDensity;
  previewLines?: 1 | 2;
  /** Shortcut hints after a click (X21, on by default). */
  showHints?: boolean;
  screenerOn?: boolean;
  customTabs?: readonly { id: string; label: string }[];
  /** The reader slot; with `listEmpty` it shows `empty` (inbox zero's next tabs) or
   *  stays blank (spec §4, specs/mail-improve.md AC22). */
  renderReader?: (
    threadId: string | null,
    ctx: { listEmpty: boolean; empty: ReactNode; v4?: V4ReaderSlot },
  ) => ReactNode;
  /** Runs before the undo key undoes triage: true when it undid something (a send). */
  onUndoFirst?: () => boolean;
  /** Actions beside "N selected" (multi-select), e.g. Labels. */
  renderSelectionActions?: (threadIds: string[]) => ReactNode;
  /** Connect an account; the first-run card names the provider it picked. */
  onConnect?: (provider?: MailConnectProvider) => void;
  /** Reconnect: the connect dialog in reconnect mode for that account (AC5). */
  onReconnect?: (accountId: string) => void;
  /** Retry now: Sync now for that account (AC5). */
  onRetryAccount?: (accountId: string) => void;
  /** A place the page renders itself instead of the thread list (the Outbox); null = the list. */
  renderPlace?: (view: MailView) => ReactNode | null;
  /** Above the list for a place (failed sends at the top of Drafts). */
  renderListTop?: (view: MailView) => ReactNode;
  /** Keys handed to sibling surfaces (snooze picker, move, compose, spine). */
  onIntent?: (intent: MailKeyId, threadIds: string[]) => void;
  initialView?: MailView;
  /** Opens with this thread selected (the `?thread=` deep link). */
  initialThreadId?: string | null;
  /** Filled with the shell's imperative API (see `MailShellApi`). */
  apiRef?: { current: MailShellApi | null };
  /** Shows Subscriptions in the rail; the page renders it in the reader slot. */
  onOpenSubscriptions?: () => void;
  subscriptionsActive?: boolean;
  /** Shows Attachments in the rail; the page renders it in the reader slot. */
  onOpenAttachments?: () => void;
  attachmentsActive?: boolean;
  /** The rail's Sync button: Sync now across accounts. */
  onSyncNow?: () => void;
  /** The rail's settings button; defaults to Settings → Mail. */
  onOpenSettings?: () => void;
  /** Called when a rail folder is picked (the page leaves Subscriptions). */
  onViewChange?: (view: MailView) => void;
  /** The open thread changed (the page's Today panel acts on it). */
  onCursorChange?: (threadId: string | null) => void;
  /** The row flags' batched spine read (`MailSpinePort.linkedKindsFor`, decision 7). */
  linkedKindsFor?: LinkedKindsRead;
  /** Threads with a draft whose send failed: their rows say "Not sent". */
  notSentThreadIds?: ReadonlySet<string>;
  /**
   * Mail v4's frame (MV4-1, `moduo:mail:v4`): the shared shell's three cards, the
   * left panel in the left one, the list and reader in the centre and `right` in
   * the right one; no hint line. Off, the shell is today's.
   */
  v4?: boolean;
  /** v4: the right card's body (the side panel's views); shown while `panel` is set. */
  right?: ReactNode;
  /** v4: the reader slot holds something that isn't a conversation (a new email,
   *  Subscriptions, Attachments): in Full it takes the list's place. */
  readerTaken?: boolean;
  /** Mail v4: Esc after the selection closes the composer (keeping the draft); true if it did. */
  closeComposer?: () => boolean;
  /** v4: leaves Subscriptions or Attachments (Esc, the back button). */
  onCloseReaderSlot?: () => void;
  /** v4: the Outbox (MV4-7), read from the compose port: its rows and the place's count. */
  v4Outbox?: V4OutboxState | null;
  /** v4: Set aside's reply boxes (MV4-6), from the page while its page shows. */
  aside?: V4AsideSlot | null;
};

export function MailShell({
  store = mailStore,
  now = Date.now,
  density = "comfortable",
  previewLines = 2,
  showHints = true,
  screenerOn = false,
  customTabs = [],
  renderReader,
  onUndoFirst,
  renderSelectionActions,
  onConnect,
  onReconnect,
  onRetryAccount,
  renderPlace,
  renderListTop,
  onIntent,
  initialView = { kind: "unified", role: "inbox" },
  initialThreadId = null,
  apiRef,
  onOpenSubscriptions,
  subscriptionsActive = false,
  onOpenAttachments,
  attachmentsActive = false,
  onSyncNow,
  onOpenSettings = openMailSettings,
  onViewChange,
  onCursorChange,
  linkedKindsFor,
  notSentThreadIds,
  v4 = false,
  right,
  readerTaken = false,
  closeComposer,
  onCloseReaderSlot,
  aside = null,
  v4Outbox = null,
}: MailShellProps) {
  const engine = useMailStore(selEngine, store) as ReturnType<MailStore["getState"]>["engine"];
  const counts = useMailStore((s) => s.counts, store);
  const accounts = useMailStore((s) => s.accounts, store);
  const failedOps = useMailStore((s) => s.failedOps, store);
  const followupsDue = useMailStore((s) => s.followupsDue, store);
  const awayReturned = useMailStore((s) => s.awayReturned, store);
  const outboxCount = useMailStore(selOutbox, store);
  const pendingOps = useMailStore(selPending, store);
  const version = useMailStore((s) => s.threadsVersion, store);

  const commands = useMemo(() => createMailCommands(store, now), [store, now]);
  const bulk = useMemo(() => createBulkCommands(store, now, commands), [store, now, commands]);

  const [view, setView] = useState<MailView>(initialView);
  const savedSearches = useSavedSearches();
  const tabbed = view.kind === "unified" && view.role === "inbox";
  const [scope, setScope] = useState<string | null>(null);
  const mailboxes = useAccountMailboxes(engine, accounts, version);
  // A folder belongs to one account already; the scope narrows the unified views.
  const scoped = view.kind === "mailbox" ? null : scope;
  const scopedInbox = scopedInboxView(mailboxes, scoped);
  // v4 (MV4-2): Display, the saved searches' tabs and their rows.
  const [picked, setTab] = useState<MailTab>({ kind: "personal" });
  const box = outboxFor(v4, v4Outbox, view);
  // v4: Mail's own search (MV4-8); its results stand in for the place's rows.
  const search = useV4Search({
    enabled: v4,
    engine,
    version,
    scope: scoped,
    mailboxes,
    nowMs: now(),
  });
  const src = useShellList({
    v4,
    store,
    engine,
    version,
    counts,
    view,
    tabbed,
    scopedInbox,
    scoped,
    accounts,
    saved: savedSearches,
    customTabs,
    picked,
    // v4's Outbox lists the compose port's sends, not the engine's rows (MV4-7).
    placeRows: searchRowsOr(search, box.rows),
  });
  const { display, setDisplay, v4Tabs, tabs, tab, listTab, win, rows, loading } = src;
  const viewCounts = useRailViewCounts(engine, version, {
    screenerOn,
    nowMs: now(),
    dueNow: followupsDue.length,
  });
  const groups = useListGroups({
    store,
    rows,
    tab: listTab,
    accounts,
    linkedKindsFor,
    // `act` is declared below; this runs only from a click.
    done: (threadIds) => void act("done", threadIds),
  });

  const place = rowPlace(view, mailboxes);

  const [sel, setSel] = useState<MailSelection>(() =>
    initialThreadId ? { ...EMPTY_SELECTION, cursor: initialThreadId } : EMPTY_SELECTION,
  );
  const {
    fullOpen,
    setFullOpen,
    opened,
    list: v4List,
  } = useShellOpen({
    v4,
    display,
    // A deep link (`?thread=`) opens its email in place in Full.
    initialOpen: initialThreadId !== null,
    sel,
    rows,
    tabbed: searchTabbed(search, tabbed),
    nowMs: now(),
  });
  const items = groups.items;
  const ids = v4 ? v4List.ids : groups.ids;
  const [hovered, setHovered] = useState<string | null>(null);
  const readerRef = useRef<HTMLElement>(null);
  // A ⌘A read in flight; a tab or place change makes it stale (spec edge cases).
  const selectAllSeq = useRef(0);
  const [legend, setLegend] = useState(false);
  const [cleared, setCleared] = useState(0);
  const failedAccount = useFailedAccounts(engine, failedOps, rows);
  const found = useV4SearchBinding(search, { sel, setSel, fullOpen, setFullOpen, ids });

  // An account removed while scoped: the scope clears and the list returns to Inbox.
  useEffect(() => {
    if (scope && !accounts.some((a) => a.id === scope)) {
      selectAllSeq.current++;
      setScope(null);
      setView(INBOX);
      setSel(EMPTY_SELECTION);
    }
  }, [scope, accounts]);

  /** A rail place, a `g` chord or "Back to Inbox": the selection starts over. */
  const selectView = (v: MailView) => {
    selectAllSeq.current++;
    // Inbox unscopes (spec §1).
    if (mailViewKey(v) === mailViewKey(INBOX)) setScope(null);
    setView(v);
    setSel(EMPTY_SELECTION);
    v4List.reset();
    setFullOpen(false);
    search.stop();
    onViewChange?.(v);
    // Opening a folder rounds it now instead of on the next sweep.
    if (v.kind === "mailbox") void engine?.openFolder?.(v.mailboxId).catch(() => {});
  };
  /** The selection keeps only the current tab's threads: switching tabs clears it. */
  const switchTab = (next: MailTab | ((t: MailTab) => MailTab)) => {
    selectAllSeq.current++;
    setTab(next);
    setSel((s) => (s.picked.length > 0 ? { ...s, picked: [] } : s));
    v4List.reset();
    setFullOpen(false);
  };
  /** ⌘A (AC20): the loaded rows at once, then every id in the tab from the engine. */
  const selectAll = () => {
    if (found.selectAll()) return;
    setSel((s) => pickAll(ids, s));
    if (!engine) return;
    const my = ++selectAllSeq.current;
    void allThreadIds(engine, { view, tab: listTab, accountId: scoped }).then(
      (all) => {
        if (my === selectAllSeq.current && all.length > 0) setSel((s) => ({ ...s, picked: all }));
      },
      () => {},
    );
  };

  // Latest list, selection and place for stable callbacks.
  const live = useRef({ ids, sel, view, tab: listTab });
  useEffect(() => {
    live.current = { ids, sel, view, tab: listTab };
  });
  // The toast's Undo outlives the render that made it: it calls the latest undo.
  const undoRef = useRef<(entry?: MailUndoEntry) => Promise<void>>(async () => {});
  const boxesRef = useRef(mailboxes);
  useEffect(() => {
    undoRef.current = undoAndOpen;
    boxesRef.current = mailboxes;
  });
  /** Where each undoable action was taken, so Undo can go back there (AC11). */
  const actedFrom = useRef(
    new WeakMap<MailUndoEntry, { view: MailView; tab: MailTab | null; list: readonly string[] }>(),
  );

  const accountNames = useMemo(
    () => Object.fromEntries(accounts.map((a) => [a.id, a.displayName || a.address])),
    [accounts],
  );
  const hues = useMemo(() => {
    const out: Record<string, LabelColor> = {};
    accounts.forEach((a, i) => (out[a.id] = LABEL_COLORS[i % LABEL_COLORS.length]!));
    return out;
  }, [accounts]);

  /** The list's move before the engine answers: advance past removed threads, or drop the picks. */
  const moveFirst = useCallback((kind: MailActKind, threadIds: string[]) => {
    const { ids: list, sel: s } = live.current;
    if (!REMOVES.has(kind)) {
      setSel((cur) => ({ ...cur, picked: [] }));
      return 0;
    }
    setSel(
      advanceAfterRemoval(list, { ...s, cursor: s.cursor ?? threadIds[0] ?? null }, threadIds),
    );
    const cleared = kind === "done" || kind === "delete" ? threadIds.length : 0;
    if (cleared) setCleared((n) => n + cleared);
    return cleared;
  }, []);

  const act = useCallback(
    async (
      kind: MailActKind,
      threadIds: string[],
      args?: MailOpInput["args"],
      opts: MailActOptions = {},
    ): Promise<MailUndoEntry | null> => {
      if (threadIds.length === 0) return null;
      const before = live.current.sel;
      const from = { view: live.current.view, tab: live.current.tab, list: live.current.ids };
      const cleared = moveFirst(kind, threadIds);
      forgetTabUndo();
      try {
        const entry = await bulk.apply(kind, threadIds, args);
        if (entry) {
          actedFrom.current.set(entry, from);
          if (!opts.quiet)
            showTriageToast({
              kind,
              count: threadIds.length,
              args,
              boxes: boxesRef.current,
              teach: opts.teach,
              onUndo: () => void undoRef.current(entry),
              v4,
            });
        }
        return entry;
      } catch (error) {
        // The engine refused: nothing moved, so the list and the picks go back.
        setSel(before);
        if (cleared) setCleared((n) => Math.max(0, n - cleared));
        const reason = humaniseError(error instanceof Error ? error.message : String(error));
        toast.error(reason ? `That didn't apply: ${reason}.` : "That didn't apply.");
        return null;
      }
    },
    [bulk, moveFirst, v4],
  );

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      act: (kind, threadIds, args, opts) => act(kind, threadIds, args, opts),
      undo: (entry) => undoAndOpen(entry),
      row: (id) => rows.find((r) => r.threadId === id) ?? null,
      open: (id) => {
        setSel({ ...EMPTY_SELECTION, cursor: id });
        // v4 Full: an email opened from outside (a link, the panel, a draft) opens in place.
        if (v4 && display.layout === "full") setFullOpen(true);
      },
      search: (q) => found.open(q),
    };
  });

  /**
   * Undo (`z`, ⌘Z, a toast's Undo): restores the threads, goes back to the place and tab
   * the action was taken in, then selects and opens the first restored thread in list
   * order (specs/mail-improve.md §3, AC11).
   */
  async function undoAndOpen(entry?: MailUndoEntry): Promise<void> {
    const stack = store.getState().undoStack;
    const target = entry ?? stack[stack.length - 1];
    if (!target) return;
    const from = actedFrom.current.get(target);
    const restored = await commands.undo(target);
    if (restored.length === 0) return;
    const order = from?.list ?? [];
    const rank = (id: string) => {
      const i = order.indexOf(id);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    const first = [...restored].sort((a, b) => rank(a) - rank(b))[0]!;
    const now = live.current;
    if (from && mailViewKey(from.view) !== mailViewKey(now.view)) selectView(from.view);
    if (from?.tab && !(now.tab && sameTab(now.tab, from.tab))) switchTab(from.tab);
    setSel({ ...EMPTY_SELECTION, cursor: first });
  }

  useEffect(() => {
    onCursorChange?.(found.readerId);
  }, [found.readerId, onCursorChange]);

  // Opening a thread reads it: the dot goes at once, the engine hears in a batch (AC8).
  const readNow = useReadOnOpen(engine, opened, rows);

  /** A click's toast names the key that does it (X21 hints, now in the toast). */
  const keyFor = useCallback(
    (id: MailKeyId) => (showHints ? (mailKeyHint(id, isMacPlatform()) ?? undefined) : undefined),
    [showHints],
  );
  /** A key's op. In New senders the sender is decided first (AC24 edge case). */
  const actKey = (kind: MailActKind, threadIds: string[]) => {
    // An Outbox email isn't a conversation: the triage keys leave it alone (MV4-7).
    if (threadIds.some(isStillRowId)) return;
    if (view.kind === "new_senders" && threadIds.length > 0) {
      toast("Allow or block the sender first", { id: MAIL_TRIAGE_TOAST });
      return;
    }
    void act(kind, threadIds);
  };

  const rowActions: MailRowActions = useMemo(
    () => ({
      open: (id) => setSel((s) => ({ ...s, cursor: id, picked: [] })),
      togglePick: (id) => setSel((s) => togglePick(s, id)),
      hover: setHovered,
      done: (id) => void act("done", [id], undefined, { teach: keyFor("email.archive") }),
      undone: (id) => void act("undone", [id]),
      snooze: (id) => onIntent?.("email.snooze", [id]),
      more: (id) => onIntent?.("email.move", [id]),
    }),
    [act, keyFor, onIntent],
  );

  const cur = () => found.targets(targets(live.current.sel));
  const toggleKind = (
    on: MailOpInput["kind"],
    off: MailOpInput["kind"],
    flag: "unread" | "pinned",
  ) => {
    const t = cur();
    const first = rows.find((r) => r.threadId === t[0]);
    actKey(first?.[flag] ? off : on, t);
  };
  const intent = (id: MailKeyId, t: string[]) => {
    if (t.length === 0 && id !== "email.compose") return false;
    if (id !== "email.compose" && t.some(isStillRowId)) return false;
    if (!v4 && V4_ONLY_KEYS.includes(id)) return false;
    onIntent?.(id, t);
  };

  const folderName = viewFolderName(view, mailboxes);
  const countView = scopedInbox ?? view;
  const state = mailListState({
    accounts,
    loading,
    rowCount: rows.length,
    view,
    isInbox: tabbed,
    folderName,
    tabLabel: tabs.find((t) => sameTab(t.tab, tab))?.label,
    clearedToday: cleared,
    others: otherTabsWithUnread(tabbed ? tabs : [], tab, counts, countView),
  });
  const v4c = useMailV4Centre({
    enabled: v4,
    store,
    engine,
    now,
    view,
    tabbed,
    folderName,
    display,
    setDisplay,
    v4Tabs,
    tab,
    switchTab,
    saved: savedSearches,
    accounts,
    scope: scoped,
    hues,
    accountNames,
    outboxCount,
    pendingOps,
    snoozedCount: viewCounts.snoozed,
    setAsideCount: viewCounts.setAside,
    asideSlot: aside,
    rows,
    placeExtras: box.extras,
    win,
    loading,
    state,
    list: v4List,
    sel,
    setSel,
    fullOpen,
    setFullOpen,
    readNow,
    self: groups.self,
    act,
    keyFor,
    onIntent,
    readerTaken,
    closeComposer,
    onCloseReaderSlot,
    onOpenSubscriptions,
    onRetryAccount,
    otherState: (st) => (
      <MailListStateView
        state={st}
        onConnect={(p) => onConnect?.(p)}
        onTab={switchTab}
        onBackToInbox={() => selectView(INBOX)}
      />
    ),
    reader: (slot) =>
      renderReader?.(found.readerId, { listEmpty: state.kind !== "rows", empty: null, v4: slot }),
    readerRef,
    right,
    search: found,
    children: <MailLegendDialog open={legend} onOpenChange={setLegend} />,
  });
  useMailShellKeys({
    ids,
    sel,
    setSel,
    targets: cur,
    expandAt: groups.expandAt,
    focusReader: () => focusIn(readerRef.current),
    actKey,
    toggle: toggleKind,
    undo: () => {
      if (onUndoFirst?.()) return;
      // v4: the toast leaves with the Undo, whichever way it came (B5).
      if (v4) toast.dismiss(MAIL_TRIAGE_TOAST);
      if (v4 && undoTabRemoval()) return;
      void undoAndOpen();
    },
    cycleTab: (delta) => {
      if (!tabbed) return false;
      switchTab((t) => cycleTab(tabs, t, delta));
    },
    openLegend: () => setLegend(true),
    intent,
    // Set aside's page only in v4 on an engine that has it (MV4-6); today's Mail leaves g h.
    goTo: (v) => {
      if (v.kind === "set_aside" && !asidePlace(v4, engine)) return false;
      selectView(v);
    },
    selectAll,
    setPanel: (panel) => {
      const view = panelForKey(panel, v4);
      if (!view) return false;
      showMailPanel(store, view);
    },
    togglePanel: () => toggleMailPanel(store),
    cyclePane,
    goTab: (kind) => {
      const def =
        kind === "custom"
          ? tabs.find((t) => t.tab.kind === "custom")
          : tabs.find((t) => t.tab.kind === kind);
      if (!def) return false;
      if (!tabbed) selectView(INBOX);
      switchTab(def.tab);
    },
    // v4's Enter, Esc and ⇧E (none while v4 is off); v4 opens grouped senders itself.
    ...v4c.keys,
  });
  const chord = useChordPending("email");

  const onBulk = (action: MailBulkAction) => {
    const t = [...sel.picked];
    if (action === "done" || action === "delete") actKey(action, t);
    else intent(BULK_INTENTS[action], t);
  };
  const bulkRows = (() => {
    if (sel.picked.length < 2) return null;
    const pickedSet = new Set(sel.picked);
    return rows.filter((r) => pickedSet.has(r.threadId));
  })();

  const goInbox = () => selectView(INBOX);

  const zero = (age: ZeroAge) => {
    void bulk.getMeToZero(view, listTab, age).then((e) => {
      if (e) setCleared((n) => n + e.threadIds.length);
    });
  };

  const onScope = (id: string) => {
    selectAllSeq.current++;
    setScope((s) => (s === id ? null : id));
    setSel(EMPTY_SELECTION);
    if (view.kind === "mailbox") setView(INBOX);
  };
  // What the left panel and today's rail share.
  const places: MailLeftPanelProps = {
    current: view,
    counts,
    accounts,
    mailboxes,
    hues,
    outboxCount,
    screenerOn,
    onSelect: selectView,
    viewCounts,
    savedSearches,
    onOpenSearch: found.open,
    loading: counts === null,
    scope,
    onScope,
    ...backfillHandlers(engine, commands),
    setAside: asidePlace(v4, engine),
    // v4: the Outbox's place reads the compose port (failed sends included, MV4-7).
    ...box.places,
  };

  const listPane = (
    <section
      aria-label="Mail list"
      data-mail-pane="list"
      data-skip-target="mail-list"
      className="flex min-h-0 w-(--mail-list-w) shrink-0 flex-col border-r border-hairline"
    >
      {tabbed && accounts.length > 0 ? (
        <MailTabs
          view={view}
          tabs={tabs}
          current={tab}
          counts={counts}
          countView={scopedInbox}
          onSelect={switchTab}
          onZero={zero}
          onCustomTabs={onOpenSettings}
        />
      ) : null}
      <PlaceHeading
        view={view}
        mailboxes={mailboxes}
        hidden={tabbed}
        accountCount={accounts.length}
      />
      <MailSystemLines
        accounts={accounts}
        outboxCount={outboxCount}
        pendingOps={pendingOps}
        awayCount={awayReturned.length}
        failed={failedOps}
        failedAccount={failedAccount}
        followups={followupsDue}
        nudgeAllowed={tabbed && tab.kind === "personal"}
        selfAddresses={accounts.map((a) => a.address)}
        nowMs={now()}
        onReconnect={onReconnect}
        onRetry={onRetryAccount}
        onDismissAway={() => commands.clearAwayAnnouncement()}
        onRetryOps={(opIds) => void Promise.all(opIds.map((id) => commands.retry(id)))}
        onUndoOps={(opIds) => void Promise.all(opIds.map((id) => commands.discard(id)))}
        onOpenThread={(id) => setSel({ ...EMPTY_SELECTION, cursor: id })}
        onDismissFollowup={(id) => void commands.dismissFollowup(id).catch(() => {})}
      />
      <div className="pt-2">
        {renderListTop?.(view)}
        {view.kind === "new_senders" ? (
          <NewSendersPanel
            rows={rows}
            openThreadId={sel.cursor}
            onDecide={(sender, decision) =>
              decideNewSender(sender, decision, {
                commands,
                save: async (kind, value) => {
                  const email = getRuntime()?.email;
                  if (!email) throw new Error("Settings aren't available");
                  return email.upsertSetting({ id: crypto.randomUUID(), kind, value });
                },
              })
            }
          />
        ) : null}
      </div>
      {sel.picked.length > 0 ? (
        <div className="mx-2 mb-1 flex items-center gap-2 px-1 text-xs text-muted-foreground">
          <span role="status">{sel.picked.length} selected</span>
          {renderSelectionActions?.([...sel.picked])}
        </div>
      ) : null}
      <MailListBody
        place={renderPlace}
        view={view}
        state={state}
        onConnect={(p) => onConnect?.(p)}
        onTab={switchTab}
        onBackToInbox={goInbox}
      >
        <MailThreadList
          items={items}
          readNow={readNow}
          cursor={sel.cursor}
          picked={sel.picked}
          hovered={hovered ?? sel.cursor}
          hues={hues}
          accountNames={accountNames}
          showHue={accounts.length > 1 && scope === null}
          density={oneLineDensity(density)}
          previewLines={previewLines}
          place={place}
          self={groups.self}
          linkedKinds={groups.linkedKinds}
          notSent={notSentThreadIds}
          offlineAccounts={groups.offlineAccounts}
          nowMs={now()}
          actions={rowActions}
          groupActions={groups.groupActions}
          onNearEnd={win.loadMore}
        />
      </MailListBody>
      {/* v4 is quiet: no hint line (design review 1). */}
      <MailHintLine
        enabled={showHints && !v4}
        rest={restHint(view, state.kind === "rows")}
        chord={chord}
      />
    </section>
  );
  const readerPane = (
    <section
      ref={readerRef}
      aria-label="Reader"
      data-mail-pane="reader"
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <ReaderSlot
        bulk={bulkRows ? { count: sel.picked.length, rows: bulkRows, onAction: onBulk } : null}
        reader={() =>
          renderReader?.(sel.cursor, {
            listEmpty: state.kind !== "rows",
            // Inbox zero: the reader offers the tabs still waiting (AC22).
            empty:
              state.kind === "tab_clear" ? (
                <MailNextTabs others={state.others} onTab={switchTab} />
              ) : null,
          })
        }
      />
    </section>
  );
  const panes = (
    <>
      {listPane}
      {readerPane}
      <MailLegendDialog open={legend} onOpenChange={setLegend} />
    </>
  );

  if (v4) {
    return (
      <MailV4Frame store={store} places={places} right={v4c.right}>
        <MailV4Centre {...v4c.centre} />
      </MailV4Frame>
    );
  }

  return (
    // min-w-0: the shell gives the side panel its room (it never pushes it off screen).
    <div className="flex h-full min-h-0 w-full min-w-0">
      <aside data-mail-pane="rail" className="flex w-56 shrink-0 flex-col border-r border-hairline">
        <MailRail
          {...places}
          onOpenSubscriptions={onOpenSubscriptions}
          subscriptionsActive={subscriptionsActive}
          onOpenAttachments={onOpenAttachments}
          attachmentsActive={attachmentsActive}
          onSync={onSyncNow}
          onOpenSettings={onOpenSettings}
          onCompose={() => onIntent?.("email.compose", [])}
          nowMs={now()}
          onConnect={() => onConnect?.()}
        />
      </aside>
      {panes}
    </div>
  );
}

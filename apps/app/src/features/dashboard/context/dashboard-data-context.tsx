// DB-5 — the shared dashboard data context (spec assumption 6). Mounts each
// module read ONCE for the whole page and shares it. Tasks and the queue come
// from the workspace's shared store (TV-D11a), the one live copy every surface
// reads, so Home reads no tasks of its own. Sources are presence-gated: a read only fires if
// a widget that needs it is somewhere in the layout (no Email fetch on a
// dashboard with no Email widget). Every source refetches on `moduo:data-refresh`
// and on tab re-focus, and degrades to its last good (or empty) value on any
// error (a widget must never wall). Values outlive the page for the session
// (`lib/resource-cache.ts`), so a return to Home draws without waiting. Reads are direct-runtime (the CT-7/CAL-7/EM-11 widget
// pattern) rather than the heavy module hooks, so Home never triggers e.g. an
// IMAP sync just by being open.
//
// TV-H1: the Team and Upcoming widgets read the same store (queue rows, Waiting
// on entries, teams), and the time widget reads your tracked task time through
// TV-D14's report, read again whenever a tracked total in the store moves.

import {
  type Context,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useOnline } from "@/components/app/bar/new/use-online";
import type { CalendarModuleBundle } from "@/features/calendar/events";
import type { ChatChannel, ChatMessage, ChatPerson } from "@/features/chat/model";
import type { NeedsAttentionItem } from "@/features/contacts/needs-attention";
import type { ReconnectItem } from "@/features/contacts/reconnect";
import {
  EMPTY_MAIL_HOME,
  type MailHomeSnapshot,
  readMailHomeFrom,
} from "@/features/email/home-source";
import { mailStore } from "@/features/email/store/mail-store";
import { useMailStore } from "@/features/email/store/use-mail-store";
import type { RecentNoteRow } from "@/features/notes/recent";
import type { NotificationItem } from "@/features/spine/notifications";
import type { RecentLinkItem } from "@/features/spine/recent";
import type { WaitingMail } from "@/features/tasks/home-waiting";
import type {
  TaskQueueEntry,
  TaskSession,
  TasksModuleBundle,
  TaskWaitingEntry,
  TimeReportRow,
} from "@/features/tasks/model";
import { reportRange } from "@/features/tasks/time-report";
import { useToday } from "@/features/tasks/use-today";
import type { TaskView } from "@/features/tasks/views";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { sessionResources, useResource } from "@/lib/resource-cache";
import { getRuntime } from "@/lib/runtime";
import type { EmailModuleBundle, HabitRow, ModuoRuntime } from "@/lib/runtime.types";
import type { AnwBoard } from "@/lib/runtime.types.anw";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { onLifecycle } from "@/lib/sync/conductor/lifecycle";
import { useStoreSnapshot, useWorkspaceStore } from "@/lib/sync/react";
import type { StoreSnapshot } from "@/lib/sync/store";
import { syncedAtFor } from "@/lib/sync/synced-at";
import { useTimeRegion } from "@/lib/time-region";
import { useAuth } from "@/providers/auth-provider";

import { countdownNeedsItems } from "../countdown-needs";
import { isKnownKind } from "../engine/grid-engine";
import type { DashboardLayout, WidgetType } from "../engine/types";
import { EMPTY_PLATE_CHAT, type PlateChatData, readPlateChat } from "../plate-source";
import { viewNeeds } from "../view-source";
import { WEATHER_REFRESH_MS, weatherPlaces, type WeatherReadings } from "../weather";

/** Any module mutation can dispatch this to refresh every live widget. */
export const DASHBOARD_DATA_REFRESH_EVENT = "moduo:data-refresh";

export function requestDashboardDataRefresh(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DASHBOARD_DATA_REFRESH_EVENT));
}

export interface WidgetSource<T> {
  data: T;
  loading: boolean;
  error: boolean;
  /**
   * When the last good value came (ms), for the kit's "Updated <time>" (HW-2,
   * AC13): with `error`, the value shown is stale. Null or absent when there is
   * no good value yet, so an error then is a first failure.
   */
  updatedAt?: number | null;
  /** Refetch now; resolves once the fresh data has been applied (awaitable). */
  reload: () => Promise<void>;
}

export interface DashboardData {
  workspaceId: string | null;
  tasks: WidgetSource<TasksModuleBundle>;
  /** Queue rows I can see (TV-D2): mine, plus others' on tasks I can see. */
  taskQueue: WidgetSource<TaskQueueEntry[]>;
  /** Task id → its finished files (AT-3's 📎 counts, from the shared store). */
  taskFiles?: ReadonlyMap<string, number>;
  /**
   * Every task you can see is in (HW-42): the server answered this session,
   * the rest (Done, Won't do, Backlog) is read, nothing was cut. Only then is a
   * task missing from the bundle really gone.
   */
  tasksComplete?: boolean;
  /** Waiting on… entries on tasks I can see (TV-D10), for the Team widget. */
  taskWaiting: WidgetSource<TaskWaitingEntry[]>;
  /** Work sessions on tasks you can see (TV-D10): Today draws each of yours as a block (HW-12). */
  taskSessions: WidgetSource<TaskSession[]>;
  /** This week's time report rows (TV-D14): the time widget keeps your own. */
  timeReport: WidgetSource<TimeReportRow[]>;
  calendar: WidgetSource<CalendarModuleBundle>;
  /** Teammates' calendars shown to you (HW-12: Today keeps your own day). */
  calendarShared: WidgetSource<readonly { calendarId: string }[]>;
  email: WidgetSource<EmailModuleBundle>;
  /** The desktop mail engine's Inbox, Snoozed and Follow-ups for Home's Inbox (HW-18). */
  mailHome: WidgetSource<MailHomeSnapshot>;
  recentNotes: WidgetSource<RecentNoteRow[]>;
  recentLinks: WidgetSource<RecentLinkItem[]>;
  notifications: WidgetSource<NotificationItem[]>;
  needsAttention: WidgetSource<NeedsAttentionItem[]>;
  reconnect: WidgetSource<ReconnectItem[]>;
  habits: WidgetSource<HabitRow[]>;
  /** ANW-12: the Board widget's groups, read only while ANW is on. */
  anwBoard: WidgetSource<AnwBoard>;
  /** HW-41: each Weather tile's place, its last good reading kept (weather-source.ts). */
  weather: WidgetSource<WeatherReadings>;
  /** HW-15: your saved Tasks views and the ones shared with you (a View's source). */
  taskViews: WidgetSource<TaskView[]>;
  /** HW-15: the workspace's Chat conversations, for a View's picker and title. */
  viewChannels: WidgetSource<ChatChannel[]>;
  /** HW-15: the newest messages of each channel a View shows, and Chat's people. */
  viewChat: WidgetSource<ViewChatData>;
  /** HW-21: your open Catch up items that ask something of you, for On my plate. */
  plateChat: WidgetSource<PlateChatData>;
  /** HW-20: mail waiting for a reply ("Remind me if no reply"), from the desktop mail engine. */
  waitingMail: WidgetSource<WaitingMailData>;
}

/** What Waiting on reads of mail (HW-20): the engine's Follow-ups, desktop only (K10). */
export interface WaitingMailData {
  rows: WaitingMail[];
}

/** What the View widgets' Chat channels read (HW-15). */
export interface ViewChatData {
  people: ChatPerson[];
  /** Channel id → its newest messages, oldest first (as `page()` answers). */
  messages: Readonly<Record<string, ChatMessage[]>>;
  /** Channels whose read failed this time (a network blip: RLS answers an empty page). */
  failed: readonly string[];
}

const EMPTY_TASKS: TasksModuleBundle = {
  buckets: [],
  tasks: [],
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
};
const EMPTY_BOARD: AnwBoard = {
  channelId: null,
  dis: [],
  leases: [],
  approvals: [],
  questions: [],
};
const NO_QUEUE: TaskQueueEntry[] = [];
const NO_FILES: ReadonlyMap<string, number> = new Map<string, number>();
const NO_WAITING: TaskWaitingEntry[] = [];
const NO_SESSIONS: TaskSession[] = [];
const EMPTY_CALENDAR: CalendarModuleBundle = {
  events: [],
  accounts: [],
  degraded: false,
  truncated: [],
};
const EMPTY_EMAIL: EmailModuleBundle = { accounts: [], refs: [], degraded: false, truncated: [] };
const NO_VIEWS: TaskView[] = [];
const EMPTY_VIEW_CHAT: ViewChatData = { people: [], messages: {}, failed: [] };
const NO_WAITING_MAIL: WaitingMailData = { rows: [] };
/** Waiting on reads at most this many mail threads (a 4×2 shows far fewer; the box shows them all). */
const WAITING_MAIL_PAGE = 100;

/** The engine's Follow-ups rows as Waiting on's mail: whom you wrote to, and when. */
export function waitingMailOf(
  rows: readonly MailThreadRow[],
  /** Your own addresses (lowercase): never the one you're waiting on. */
  mine: ReadonlySet<string> = new Set(),
): WaitingMail[] {
  const out: WaitingMail[] = [];
  const notMine = (a: { email: string }) => !mine.has(a.email.trim().toLowerCase());
  for (const r of rows) {
    if (r.followUpAtMs == null) continue;
    // The desktop engine's rows carry no recipients yet: then the other side's last sender.
    const to = r.to?.find(notMine) ?? r.senders.find(notMine) ?? null;
    out.push({
      threadId: r.threadId,
      subject: r.subject.trim() || "(No subject)",
      who: to?.name?.trim() || to?.email || "No reply yet",
      whoEmail: to?.email ?? null,
      sinceMs: r.lastDateMs,
      dueMs: r.followUpAtMs,
    });
  }
  return out;
}
/** A View shows at most this many messages (4×4, two columns, with room for "N more"). */
const VIEW_CHAT_PAGE = 40;

/**
 * A store-backed source's state for the kit (HW-10, AC13), from the shared
 * store's snapshot and when it was last in step with the server
 * (`lib/sync/synced-at.ts`):
 * - loading until its first answer (the device copy or the server);
 * - a first load that failed with nothing on the device is an error with no
 *   stamp, so the tile shows the error state with a retry;
 * - a later read that failed, or being offline, with tasks on show is an
 *   error with the stamp, so the tile keeps them and says "Updated 10:31".
 *   With no stamp at all (none was ever kept) it stays quiet rather than
 *   walling good tasks.
 */
export function storeSignals(
  snap: Pick<StoreSnapshot, "loaded" | "error" | "syncError" | "offline">,
  hasStore: boolean,
  syncedAt: number | null,
): Pick<WidgetSource<unknown>, "loading" | "error" | "updatedAt"> {
  if (!hasStore) return { loading: false, error: false, updatedAt: null };
  if (!snap.loaded) return { loading: true, error: false, updatedAt: null };
  if (snap.error) return { loading: false, error: true, updatedAt: null };
  const behind = snap.syncError !== null || snap.offline;
  return { loading: false, error: behind && syncedAt !== null, updatedAt: syncedAt };
}

function idleSource<T>(data: T): WidgetSource<T> {
  return { data, loading: false, error: false, reload: () => Promise.resolve() };
}

/**
 * One presence-gated, race-safe read, kept for the session: its last good value
 * lives in the session cache (`lib/resource-cache.ts`), so coming back to Home
 * draws it on the first render and the refresh runs behind it (`loading` is
 * true only while there's no value yet). When `enabled` is false it stays idle
 * (never fetches). Reads again on mount, on `moduo:data-refresh`, on tab
 * re-focus and when `refreshKey` changes; the latest read wins; a failed read
 * keeps the last good value (or `empty`) and sets `error`.
 */
function useSource<T>(
  name: string,
  enabled: boolean,
  userId: string | null,
  workspaceId: string | null,
  empty: T,
  fetcher: (runtime: ModuoRuntime, workspaceId: string) => Promise<T>,
  /** Read again whenever this changes (a stamp of what the read depends on). */
  refreshKey: string | number = 0,
): WidgetSource<T> {
  const key =
    enabled && userId && workspaceId ? `dashboard:${name}:${userId}:${workspaceId}` : null;
  const snap = useResource<T>(key);
  const fetcherRef = useRef(fetcher);
  // The first `empty` stays: array sources pass a fresh `[]` per render, and a
  // new identity each render would redraw every reader.
  const [emptyValue] = useState(empty);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  const read = useCallback((): Promise<void> => {
    const runtime = getRuntime();
    if (!key || !workspaceId || !runtime) return Promise.resolve();
    return sessionResources.fetch(key, () => fetcherRef.current(runtime, workspaceId));
  }, [key, workspaceId]);

  // On mount and on a new stamp, always a fresh read (the latest wins): reusing
  // one still out from an earlier visit could miss an edit made since.
  useEffect(() => {
    void read();
  }, [read, refreshKey]);

  useEffect(() => {
    if (!key || typeof window === "undefined") return;
    const onRefresh = () => void read();
    // Shown again: read again (from the app's one lifecycle source, DP-2).
    const stopHearing = onLifecycle((event) => {
      if (event === "visible") void read();
    });
    window.addEventListener(DASHBOARD_DATA_REFRESH_EVENT, onRefresh);
    return () => {
      window.removeEventListener(DASHBOARD_DATA_REFRESH_EVENT, onRefresh);
      stopHearing();
    };
  }, [key, read]);

  const data = key && snap.data !== undefined ? snap.data : emptyValue;
  const loading = !!key && snap.loading;
  const error = !!key && snap.error;
  const updatedAt = key ? (snap.updatedAt ?? null) : null;
  return useMemo(
    () => ({ data, loading, error, updatedAt, reload: read }),
    [data, loading, error, updatedAt, read],
  );
}

/** The kinds that read your bell's notices (Activity; On my plate's task rows, HW-21). */
const NOTICE_KINDS: readonly WidgetType[] = ["activity", "on-my-plate"];

/** The kinds that read the tasks' waits (Team; Waiting on, HW-20; On my plate, HW-21). */
const WAITING_KINDS: readonly WidgetType[] = ["team", "waiting-on", "on-my-plate"];

/** How long a burst of Catch up row changes settles before a re-read (Catch up's own wait). */
const CATCHUP_SETTLE_MS = 400;

/**
 * A count that goes up once a burst of your Catch up rows in this workspace
 * settles (or a gap may have been missed), through the chat port's live feed.
 * Idle while `userId` is null or the runtime has no live rows.
 */
function useCatchupStamp(userId: string | null, workspaceId: string | null): number {
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    const listen = getRuntime()?.chat?.onCatchupChange;
    if (!userId || !listen || typeof window === "undefined") return;
    let timer: number | null = null;
    const stop = listen(userId, (ws) => {
      if (ws !== null && ws !== workspaceId) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        setStamp((n) => n + 1);
      }, CATCHUP_SETTLE_MS);
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      stop();
    };
  }, [userId, workspaceId]);
  return stamp;
}

/**
 * HW-21: On my plate's chat (your open Catch up items that ask something of
 * you): read on mount, when Home is back in front, and when your Catch up rows
 * move (an item answered in Chat leaves Home too). Only with an On my plate
 * tile and Chat to read.
 */
function usePlateChatSource(
  wanted: boolean,
  chatVisible: boolean,
  userId: string | null,
  workspaceId: string | null,
): WidgetSource<PlateChatData> {
  const on = wanted && chatVisible;
  const stamp = useCatchupStamp(on ? userId : null, workspaceId);
  return useSource<PlateChatData>(
    "plate-chat",
    on,
    userId,
    workspaceId,
    EMPTY_PLATE_CHAT,
    readPlateChat,
    stamp,
  );
}

/** A count that goes up every `ms` while `on` (a source's refresh stamp). */
function useTicker(ms: number, on: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), ms);
    return () => window.clearInterval(timer);
  }, [ms, on]);
  return tick;
}

const DEFAULT_DATA: DashboardData = {
  workspaceId: null,
  tasks: idleSource(EMPTY_TASKS),
  taskQueue: idleSource<TaskQueueEntry[]>([]),
  taskWaiting: idleSource<TaskWaitingEntry[]>([]),
  taskSessions: idleSource<TaskSession[]>([]),
  timeReport: idleSource<TimeReportRow[]>([]),
  calendar: idleSource(EMPTY_CALENDAR),
  calendarShared: idleSource<readonly { calendarId: string }[]>([]),
  email: idleSource(EMPTY_EMAIL),
  mailHome: idleSource(EMPTY_MAIL_HOME),
  recentNotes: idleSource<RecentNoteRow[]>([]),
  recentLinks: idleSource<RecentLinkItem[]>([]),
  notifications: idleSource<NotificationItem[]>([]),
  needsAttention: idleSource<NeedsAttentionItem[]>([]),
  reconnect: idleSource<ReconnectItem[]>([]),
  habits: idleSource<HabitRow[]>([]),
  anwBoard: idleSource(EMPTY_BOARD),
  weather: idleSource<WeatherReadings>({}),
  taskViews: idleSource<TaskView[]>([]),
  viewChannels: idleSource<ChatChannel[]>([]),
  viewChat: idleSource(EMPTY_VIEW_CHAT),
  plateChat: idleSource(EMPTY_PLATE_CHAT),
  waitingMail: idleSource(NO_WAITING_MAIL),
  // HW-42: every source key needs a default, or it gets no context.
  tasksComplete: false,
};

// One context per source (TS-3b): a widget reads only the sources it shows,
// so a task change re-renders the task widgets and never Email's or Notes'.
// The provider holds the shared store's snapshot; each source keeps its
// identity until its own slice moves, so its context alone changes.
type SourceKey = keyof DashboardData;

const SOURCE_KEYS = Object.keys(DEFAULT_DATA).concat("taskFiles") as SourceKey[];

const sourceContexts = Object.fromEntries(
  SOURCE_KEYS.map((key) => [key, createContext<unknown>(DEFAULT_DATA[key])]),
) as { [K in SourceKey]: Context<DashboardData[K]> };

/**
 * The kinds that read the workspace's task store: any one of them placed on
 * Home holds it (a widget block that reads tasks adds its kind here).
 */
export const TASK_STORE_KINDS: readonly WidgetType[] = [
  "focus",
  "calendar",
  "today",
  "focus-timer",
  "pomodoro",
  "team",
  "upcoming",
  "timetracking",
  // HW-14:
  "deadlines",
  // HW-21:
  "on-my-plate",
  // HW-20:
  "waiting-on",
];

/** The set of widget types placed anywhere in the layout (across all pages). */
function presentTypes(layout: DashboardLayout): Set<WidgetType> {
  const set = new Set<WidgetType>();
  for (const page of layout.pages) {
    for (const widget of page.widgets) {
      // A kind a newer client saved needs no source here.
      if (isKnownKind(widget.type)) set.add(widget.type);
    }
  }
  return set;
}

export function DashboardDataProvider({
  layout,
  workspaceId,
  children,
}: {
  layout: DashboardLayout;
  workspaceId: string | null;
  children: ReactNode;
}) {
  const present = useMemo(() => presentTypes(layout), [layout]);
  const has = (type: WidgetType) => present.has(type);
  // HW-15: what the placed View widgets' sources read (by each one's config).
  const views = useMemo(() => viewNeeds(layout), [layout]);
  // HW-42: a Countdown to an item (or picking one) reads Calendar and the task store.
  const countdownItems = useMemo(() => countdownNeedsItems(layout), [layout]);
  const viewChatKey = views.chatChannelIds.join(",");
  const chatVisible = useContext(WorkspaceContext)?.modulePermissions.chat !== "none";

  // Tasks and my queue come from the workspace's shared store (TV-D11a): the
  // copy the app shell keeps live, so Home reads nothing of its own for them
  // and a change anywhere shows here at once. Calendar-today composes tasks +
  // events, Team and Upcoming read tasks, queues and teams, and the time widget
  // watches the tracked totals, so any of them holds the store.
  const { userId } = useAuth();
  const tasksAccess = useContext(WorkspaceContext)?.modulePermissions.tasks ?? "none";
  const tasksVisible = tasksAccess !== "none";
  const store = useWorkspaceStore(
    getRuntime(),
    userId,
    workspaceId,
    (TASK_STORE_KINDS.some(has) || views.any || countdownItems) && tasksVisible,
  );
  const snap = useStoreSnapshot(store);
  const reloadStore = useCallback(async () => {
    await store?.reload();
  }, [store]);
  // The store's freshness (HW-10, AC13): a later read that failed keeps the
  // tasks on show with "Updated <time>"; a first one shows the error state.
  const syncedAt = useMemo(
    () => (store && workspaceId ? syncedAtFor(workspaceId, snap, Date.now()) : null),
    [store, workspaceId, snap],
  );
  const {
    loading: storeLoading,
    error: storeError,
    updatedAt: storeUpdatedAt,
  } = storeSignals(snap, !!store, syncedAt);
  const tasks = useMemo<WidgetSource<TasksModuleBundle>>(
    () => ({
      data: store ? snap.bundle : EMPTY_TASKS,
      loading: storeLoading,
      error: storeError,
      updatedAt: storeUpdatedAt,
      reload: reloadStore,
    }),
    [store, snap.bundle, storeLoading, storeError, storeUpdatedAt, reloadStore],
  );
  // The Focus widget shows my Focus line-up (TV-D4, HW-10); the Team widget counts
  // everyone's (only on tasks I can see: the queue's read policy asks the task's).
  // HW-11: the Focus timer starts on my Up next's head and skips to the next.
  // HW-15: a View's Filter may ask "In my Focus" and "Waiting on".
  // HW-21: On my plate drops an assigned task once it's in your Focus.
  const wantsQueue =
    has("focus") ||
    has("team") ||
    has("focus-timer") ||
    has("pomodoro") ||
    has("on-my-plate") ||
    views.tasks;
  const taskQueue = useMemo<WidgetSource<TaskQueueEntry[]>>(
    () => ({
      data: store && wantsQueue ? snap.queue : NO_QUEUE,
      loading: storeLoading,
      error: storeError,
      updatedAt: storeUpdatedAt,
      reload: reloadStore,
    }),
    [store, wantsQueue, snap.queue, storeLoading, storeError, storeUpdatedAt, reloadStore],
  );
  // HW-20: Waiting on lists the tasks that wait on someone; HW-21: a task
  // handed to you is a wait that names you.
  const wantsWaiting = WAITING_KINDS.some((kind) => present.has(kind)) || views.tasks;
  const taskWaiting = useMemo<WidgetSource<TaskWaitingEntry[]>>(
    () => ({
      data: store && wantsWaiting ? snap.waiting : NO_WAITING,
      loading: storeLoading,
      error: storeError,
      updatedAt: storeUpdatedAt,
      reload: reloadStore,
    }),
    [store, wantsWaiting, snap.waiting, storeLoading, storeError, storeUpdatedAt, reloadStore],
  );
  const wantsSessions = has("today");
  const taskSessions = useMemo<WidgetSource<TaskSession[]>>(
    () => ({
      data: store && wantsSessions ? snap.sessions : NO_SESSIONS,
      loading: storeLoading,
      error: storeError,
      updatedAt: storeUpdatedAt,
      reload: reloadStore,
    }),
    [store, wantsSessions, snap.sessions, storeLoading, storeError, storeUpdatedAt, reloadStore],
  );
  // The time widget: this week (Time & region's week and zone), read again
  // when a tracked total in the store moves (a Focus save, Add time…, a
  // teammate's save on a shared task) or Time & region changes.
  const wantsTime = has("timetracking") && tasksVisible;
  const region = useTimeRegion();
  // A new day (a new week) reads again even when nothing was tracked: the
  // saved zone's day, the one the report dates entries in (MOD-110).
  const today = useToday(region.timeZone);
  const trackedStamp = useMemo(() => {
    if (!wantsTime || !store) return 0;
    let sum = 0;
    for (const t of snap.bundle.tasks) sum += t.timeSpentSeconds || 0;
    return sum;
  }, [wantsTime, store, snap.bundle.tasks]);
  const timeReport = useSource<TimeReportRow[]>(
    "time-report",
    wantsTime,
    userId,
    workspaceId,
    [],
    async (rt, ws) => {
      const range = reportRange(
        "this_week",
        new Date(),
        region.weekStartsOn,
        null,
        region.timeZone,
      );
      const res = await rt.tasks.timeReport({
        workspaceId: ws,
        from: range.from,
        to: range.to,
        zone: region.timeZone,
      });
      return res.rows;
    },
    `${trackedStamp}:${today}:${region.weekStartsOn}:${region.timeZone}`,
  );
  const calendar = useSource(
    "calendar",
    has("calendar") || has("today") || countdownItems,
    userId,
    workspaceId,
    EMPTY_CALENDAR,
    (rt, ws) => rt.calendar.listModule(ws),
  );
  // Today (HW-12) keeps your own day: teammates' calendars shown to you leave it.
  // So does Countdown's item picker (HW-42).
  const calendarShared = useSource<readonly { calendarId: string }[]>(
    "calendar-shared",
    has("today") || countdownItems,
    userId,
    workspaceId,
    [],
    async (rt, ws) => (await rt.calendar.sharedWithMe?.(ws)) ?? [],
  );
  const email = useSource("email", has("email"), userId, workspaceId, EMPTY_EMAIL, (rt, ws) =>
    rt.email.listModule(ws),
  );
  const mailHome = useMailHomeSource(has("inbox"), userId, workspaceId);
  const recentNotes = useSource<RecentNoteRow[]>(
    "notes",
    has("notes"),
    userId,
    workspaceId,
    [],
    (rt, ws) => rt.notesV2.recent({ workspaceId: ws, limit: 12 }),
  );
  const recentLinks = useSource<RecentLinkItem[]>(
    "recent-links",
    has("recently-linked"),
    userId,
    workspaceId,
    [],
    (rt, ws) => rt.spine.recentLinks({ workspaceId: ws, limit: 20 }),
  );
  // HW-21: On my plate reads your bell's task notices (assigned, mentioned, comments).
  const notifications = useSource<NotificationItem[]>(
    "notifications",
    NOTICE_KINDS.some((kind) => present.has(kind)),
    userId,
    workspaceId,
    [],
    (rt, ws) => rt.spine.listNotifications({ workspaceId: ws, limit: 40 }),
  );
  const needsAttention = useSource<NeedsAttentionItem[]>(
    "needs-attention",
    has("needs-attention"),
    userId,
    workspaceId,
    [],
    (rt, ws) => rt.contacts.needsAttention({ workspaceId: ws }),
  );
  const reconnect = useSource<ReconnectItem[]>(
    "reconnect",
    has("reconnect"),
    userId,
    workspaceId,
    [],
    (rt, ws) => rt.contacts.reconnect({ workspaceId: ws }),
  );
  const habits = useSource<HabitRow[]>("habits", has("habits"), userId, workspaceId, [], (rt, ws) =>
    rt.habits.list(ws),
  );
  // ANW-12: the Board's groups, read only while ANW is on and a Board is placed.
  const anwOn = useContext(WorkspaceContext)?.anwEnabled ?? false;
  const anwBoard = useSource(
    "anw-board",
    has("board") && anwOn,
    userId,
    workspaceId,
    EMPTY_BOARD,
    (rt, ws) => rt.anw.board(ws),
  );

  // HW-41: Weather, one read per place on Home, again every 15 minutes while a
  // tile shows it. The read's code loads on demand (off first load); a place
  // read recently is kept, so Home's refresh on every write costs nothing.
  const places = useMemo(() => weatherPlaces(layout), [layout]);
  const wantsWeather = has("weather") && places.length > 0;
  const weatherTick = useTicker(WEATHER_REFRESH_MS, wantsWeather);
  // Back online, read again at once: "Offline, from 08:40" shouldn't sit as "Updated 08:40".
  const online = useOnline();
  const weatherLast = useRef<WeatherReadings>({});
  const weather = useSource<WeatherReadings>(
    "weather",
    wantsWeather,
    userId,
    workspaceId,
    {},
    async () => {
      const { readWeather } = await import("../weather-source");
      return readWeather(places, weatherLast.current, Date.now());
    },
    `${places.map((p) => p.key).join("|")}:${weatherTick}:${online}`,
  );
  useEffect(() => {
    weatherLast.current = weather.data;
  }, [weather.data]);
  // HW-15: a View's saved Tasks views come with the store; its Chat channels
  // are read per channel (only the ones placed Views show) and on refresh.
  const taskViews = useMemo<WidgetSource<TaskView[]>>(
    () => ({
      data: store && views.any ? snap.views : NO_VIEWS,
      loading: storeLoading,
      error: storeError,
      updatedAt: storeUpdatedAt,
      reload: reloadStore,
    }),
    [store, views.any, snap.views, storeLoading, storeError, storeUpdatedAt, reloadStore],
  );
  const viewChannels = useSource<ChatChannel[]>(
    "view-channels",
    views.any && chatVisible,
    userId,
    workspaceId,
    [],
    (rt, ws) => rt.chat.listChannels(ws),
  );
  const viewChat = useSource<ViewChatData>(
    "view-chat",
    views.chatChannelIds.length > 0 && chatVisible,
    userId,
    workspaceId,
    EMPTY_VIEW_CHAT,
    async (rt, ws) => {
      const ids = viewChatKey.split(",").filter(Boolean);
      const [people, pages] = await Promise.all([
        rt.chat.people(ws),
        Promise.all(ids.map((channelId) => rt.chat.page({ channelId, limit: VIEW_CHAT_PAGE }))),
      ]);
      if (people.error) throw new Error(people.error.message);
      const messages: Record<string, ChatMessage[]> = {};
      const failed: string[] = [];
      ids.forEach((id, i) => {
        const page = pages[i];
        if (page?.data) messages[id] = page.data;
        else failed.push(id);
      });
      // Every channel failing is the read failing, not every channel gone.
      if (ids.length > 0 && failed.length === ids.length) {
        throw new Error("Chat could not be read");
      }
      return { people: people.data, messages, failed };
    },
    viewChatKey,
  );

  const plateChat = usePlateChatSource(has("on-my-plate"), chatVisible, userId, workspaceId);
  // HW-20: the mail Waiting on lists, from the desktop engine's Follow-ups (a
  // local read, no sync). On the web there's no engine: mail is left out (K10).
  const waitingMail = useSource<WaitingMailData>(
    "waiting-mail",
    has("waiting-on"),
    userId,
    workspaceId,
    NO_WAITING_MAIL,
    async (rt) => {
      const engine = rt.email.engine;
      if (!engine) return NO_WAITING_MAIL;
      try {
        const [page, accounts] = await Promise.all([
          engine.listThreads({ view: { kind: "followups" }, limit: WAITING_MAIL_PAGE }),
          engine.listAccounts(),
        ]);
        const mine = new Set(accounts.map((a) => a.address.trim().toLowerCase()));
        return { rows: waitingMailOf(page.rows, mine) };
      } catch (e) {
        // The engine starts at sign-in; a read just before that is no mail yet, not a failure.
        if (String(e).includes("mail_not_started")) return NO_WAITING_MAIL;
        throw e;
      }
    },
  );

  // A task's finished files (AT-3's 📎 mark on the widget's rows), live.
  const taskFiles = store ? snap.attachmentCounts : NO_FILES;
  const tasksComplete =
    !!store &&
    snap.loaded &&
    !snap.fromCache &&
    snap.restLoaded &&
    !snap.error &&
    snap.syncError === null &&
    snap.bundle.truncated.length === 0;

  const value = useMemo<DashboardData>(
    () => ({
      workspaceId,
      tasks,
      taskQueue,
      taskFiles,
      tasksComplete,
      taskWaiting,
      taskSessions,
      timeReport,
      calendar,
      calendarShared,
      email,
      mailHome,
      recentNotes,
      recentLinks,
      notifications,
      needsAttention,
      reconnect,
      habits,
      anwBoard,
      weather,
      taskViews,
      viewChannels,
      viewChat,
      plateChat,
      waitingMail,
    }),
    [
      workspaceId,
      tasks,
      taskQueue,
      taskFiles,
      tasksComplete,
      taskWaiting,
      taskSessions,
      timeReport,
      calendar,
      calendarShared,
      email,
      mailHome,
      recentNotes,
      recentLinks,
      notifications,
      needsAttention,
      reconnect,
      habits,
      anwBoard,
      weather,
      taskViews,
      viewChannels,
      viewChat,
      plateChat,
      waitingMail,
    ],
  );

  return <DashboardSources value={value}>{children}</DashboardSources>;
}

/**
 * HW-18: Home's Inbox reads the desktop mail engine the app chrome already
 * binds (Mail's provider); it never starts one. On the web there is no engine:
 * the web state. On the desktop the first read waits for the engine (the tile
 * shows loading meanwhile), and it reads again when its threads, counts or
 * accounts change.
 */
function useMailHomeSource(
  enabled: boolean,
  userId: string | null,
  workspaceId: string | null,
): WidgetSource<MailHomeSnapshot> {
  const engine = useMailStore((s) => s.engine);
  const version = useMailStore((s) => s.threadsVersion);
  const badge = useMailStore((s) => s.badge);
  const accounts = useMailStore((s) => s.accounts);
  // Mail's controller re-checks due reminders every 30 s: one coming due re-reads Home too.
  const due = useMailStore((s) => s.followupsDue.map((r) => r.threadId).join(","));
  const web = !(getRuntime()?.capabilities?.hasEmail ?? false);
  const accountsStamp = accounts.map((a) => `${a.id}:${a.syncState}`).join(",");
  return useSource(
    "mail-home",
    enabled,
    userId,
    workspaceId,
    EMPTY_MAIL_HOME,
    () => readMailHomeFrom(mailStore, web),
    `${engine ? 1 : 0}:${version}:${badge}:${accountsStamp}:${due}`,
  );
}

/** Each source into its own context (the provider's, or a story's sample data). */
export function DashboardSources({
  value,
  children,
}: {
  value: DashboardData;
  children: ReactNode;
}) {
  let tree = children;
  for (const key of SOURCE_KEYS) {
    const Source = sourceContexts[key] as Context<unknown>;
    tree = <Source.Provider value={value[key]}>{tree}</Source.Provider>;
  }
  return <>{tree}</>;
}

/**
 * A source's last value this session, read without fetching (HW-6: the "when"
 * that picks Home's opening page uses the calendar already in hand).
 */
export function peekDashboardSource<T>(
  name: string,
  userId: string | null,
  workspaceId: string | null,
): T | undefined {
  if (!userId || !workspaceId) return undefined;
  return sessionResources.peek<T>(`dashboard:${name}:${userId}:${workspaceId}`).data;
}

/**
 * Some sources again, for a subtree (HW-6: a scoped page's widgets read its
 * filtered sources). The keys given keep their order, so the tree's shape holds.
 */
export function DashboardSourceOverrides({
  value,
  children,
}: {
  value: Partial<DashboardData>;
  children: ReactNode;
}) {
  let tree = children;
  for (const key of SOURCE_KEYS) {
    if (!(key in value)) continue;
    const Source = sourceContexts[key] as Context<unknown>;
    tree = <Source.Provider value={value[key]}>{tree}</Source.Provider>;
  }
  return <>{tree}</>;
}

/**
 * One source, re-rendering only when it changes (TS-3b). Idle-empty outside a
 * provider (stories without sample data).
 */
export function useDashboardSource<K extends SourceKey>(key: K): DashboardData[K] {
  return useContext(sourceContexts[key]);
}

// ── Story / test helpers ────────────────────────────────────────────────────
// `DashboardSources` + a loaded-source wrapper let a story inject sample data
// without the fetching provider (Storybook render is blocked in worktrees, so
// this is the human-capture path for DB-8's visual baselines).

/** Wrap sample data as a settled (non-loading) source. */
export function loadedSource<T>(data: T): WidgetSource<T> {
  return { data, loading: false, error: false, reload: () => Promise.resolve() };
}

/** A fully-formed data context from partial sample sources (rest idle-empty). */
export function makeMockDashboardData(overrides: Partial<DashboardData> = {}): DashboardData {
  return { ...DEFAULT_DATA, workspaceId: "ws-mock", ...overrides };
}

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
import type { ReachSignals } from "@/features/contacts/reach";
import type { ReconnectItem } from "@/features/contacts/reconnect";
import {
  EMPTY_MAIL_HOME,
  type MailHomeSnapshot,
  readMailHomeFrom,
} from "@/features/email/home-source";
import { mailStore } from "@/features/email/store/mail-store";
import { useMailStore } from "@/features/email/store/use-mail-store";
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
import type { TaskView } from "@/features/tasks/views";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { sessionResources, useResource } from "@/lib/resource-cache";
import { getRuntime } from "@/lib/runtime";
import type { EmailModuleBundle, HabitRow, ModuoRuntime } from "@/lib/runtime.types";
import type { AnwBoard } from "@/lib/runtime.types.anw";
import { onLifecycle } from "@/lib/sync/conductor/lifecycle";
import { useStoreSnapshot, useWorkspaceStore } from "@/lib/sync/react";
import type { StoreSnapshot } from "@/lib/sync/store";
import { syncedAtFor } from "@/lib/sync/synced-at";
import { useAuth } from "@/providers/auth-provider";

import type { CatchupChatData, MeetingNotesData } from "../close-day";
import { countdownNeedsItems } from "../countdown-needs";
import { isKnownKind } from "../engine/grid-engine";
import type { DashboardLayout, WidgetType } from "../engine/types";
import { hubNeeds, type HubReads, NO_HUB_READS } from "../hub-subject";
import { EMPTY_PLATE_CHAT, type PlateChatData } from "../plate-source";
import { viewNeeds } from "../view-source";
import { WEATHER_REFRESH_MS, weatherPlaces, type WeatherReadings } from "../weather";
import { activityOnScopedPage } from "./activity-data";
import { EMPTY_CATCHUP_CHAT, NO_MEETING_NOTES, useCloseDayData } from "./close-day-data";
import {
  type GettingStartedData,
  NO_GETTING_STARTED,
  useGettingStartedSource,
} from "./getting-started-data";
import { useHubSource } from "./hub-data";
import {
  NO_PINNED_NOTES,
  type PinnedNotesRead,
  type RecentNoteRow,
  usePinnedNotesSource,
  useRecentNotesSource,
} from "./notes-data";
import { usePlateChatSource } from "./plate-chat-data";
import { type ClientNames, NO_CLIENT_NAMES, useClientNamesSource } from "./project-progress-data";
import { useTimeReport } from "./time-data";
import { idleSource, useSource, type WidgetSource } from "./use-source";
import { waitingMailOf } from "./waiting-mail";

export {
  DASHBOARD_DATA_REFRESH_EVENT,
  requestDashboardDataRefresh,
  type WidgetSource,
} from "./use-source";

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
  /** HW-22: contacts, company names and follow-ups due by today, for People to reach. */
  peopleToReach: WidgetSource<ReachSignals>;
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
  /** HW-20: mail waiting for a reply ("Remind me if no reply"), from the desktop mail engine. */
  waitingMail: WidgetSource<WaitingMailData>;
  /** HW-21: your open Catch up items that ask something of you, for On my plate. */
  plateChat: WidgetSource<PlateChatData>;
  /** HW-16: Catch up's open items and the messages they point at (chat asked of you). */
  catchupChat: WidgetSource<CatchupChatData>;
  /** HW-16: which of today's meetings have a linked note. */
  meetingNotes: WidgetSource<MeetingNotesData>;
  /** HW-30: what the Hubs are about (`context/hub-data.ts`). */
  hub: WidgetSource<HubReads>;
  /** HW-47: the desktop app opened, and Home made yours (`context/getting-started-data.ts`). */
  gettingStarted: WidgetSource<GettingStartedData>;
  /** HW-48: client names for Project progress (`context/project-progress-data.ts`). */
  clientNames: WidgetSource<ClientNames>;
  /** HW-53 (`context/notes-data.ts`). */
  pinnedNotes: WidgetSource<PinnedNotesRead>;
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
/** HW-22: nobody to reach yet (`features/contacts/reach.ts` stays out of first load). */
const EMPTY_REACH: ReachSignals = { contacts: [], companies: [], followUps: [] };
const NO_WAITING_MAIL: WaitingMailData = { rows: [] };
/** Waiting on reads at most this many mail threads (a 4×2 shows far fewer; the box shows them all). */
const WAITING_MAIL_PAGE = 100;

export { waitingMailOf };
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
  peopleToReach: idleSource<ReachSignals>(EMPTY_REACH),
  habits: idleSource<HabitRow[]>([]),
  anwBoard: idleSource(EMPTY_BOARD),
  weather: idleSource<WeatherReadings>({}),
  taskViews: idleSource<TaskView[]>([]),
  viewChannels: idleSource<ChatChannel[]>([]),
  viewChat: idleSource(EMPTY_VIEW_CHAT),
  waitingMail: idleSource(NO_WAITING_MAIL),
  plateChat: idleSource(EMPTY_PLATE_CHAT),
  catchupChat: idleSource(EMPTY_CATCHUP_CHAT),
  meetingNotes: idleSource(NO_MEETING_NOTES),
  hub: idleSource(NO_HUB_READS),
  gettingStarted: idleSource(NO_GETTING_STARTED),
  clientNames: idleSource(NO_CLIENT_NAMES),
  pinnedNotes: idleSource(NO_PINNED_NOTES),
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
  // HW-13:
  "up-next",
  // HW-20:
  "waiting-on",
  // HW-21:
  "on-my-plate",
  // HW-16:
  "close-day",
  // HW-30:
  "hub",
  // HW-43:
  "time",
  // HW-45: the projects, so the line and the button know the page's project.
  "quick-capture",
  // HW-47: "Capture a task" ticks on a task of your own.
  "getting-started",
  // HW-48:
  "project-progress",
  // HW-51:
  "agenda",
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
  const hasAny = (...types: WidgetType[]) => types.some(has);
  // Today (HW-12) and Up next (HW-13) read your own day: the calendar, the
  // shared calendars that leave it, and Focus sessions.
  // HW-30: a Hub's next meeting reads your calendar the same way. HW-51: Agenda's week too.
  const wantsDay = hasAny("today", "up-next", "hub", "agenda");
  // HW-15: what the placed View widgets' sources read (by each one's config).
  const views = useMemo(() => viewNeeds(layout), [layout]);
  // HW-42: a Countdown to an item (or picking one) reads Calendar and the task store.
  const countdownItems = useMemo(() => countdownNeedsItems(layout), [layout]);
  // HW-35: Activity on a scoped page follows the scope's tasks.
  const activityScoped = useMemo(() => activityOnScopedPage(layout), [layout]);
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
    (TASK_STORE_KINDS.some(has) || views.any || countdownItems || activityScoped) && tasksVisible,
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
  // HW-13: Up next falls back to my Up next's head when no meeting is left.
  const wantsQueue = hasAny("focus", "team", "focus-timer", "pomodoro", "up-next") || views.tasks;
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
  // HW-20: Waiting on lists the tasks that wait on someone; HW-21: a task handed to you.
  const wantsWaiting = hasAny("team", "waiting-on", "on-my-plate") || views.tasks;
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
  const wantsSessions = wantsDay;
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
  // HW-43: Time, the last 7 days (context/time-data.ts). A saved
  // timetracking tile loads as Time; both kinds read it.
  const timeReport = useTimeReport({
    enabled: hasAny("time", "timetracking") && tasksVisible,
    userId,
    workspaceId,
    // Without the store the snapshot has no tasks, so the stamp stays 0.
    tasks: snap.bundle.tasks,
  });
  // HW-16: Close the day asks which of today's meetings have no notes.
  const calendar = useSource(
    "calendar",
    // HW-47: "Connect a calendar" ticks on a calendar login of your own.
    hasAny("calendar", "close-day", "getting-started", "month") || wantsDay || countdownItems,
    userId,
    workspaceId,
    EMPTY_CALENDAR,
    (rt, ws) => rt.calendar.listModule(ws),
  );
  // Today (HW-12) keeps your own day: teammates' calendars shown to you leave it.
  // So do Countdown's item picker (HW-42), Up next (HW-13) and Month (HW-52).
  const calendarShared = useSource<readonly { calendarId: string }[]>(
    "calendar-shared",
    hasAny("close-day", "month") || wantsDay || countdownItems,
    userId,
    workspaceId,
    [],
    async (rt, ws) => (await rt.calendar.sharedWithMe?.(ws)) ?? [],
  );
  const email = useSource("email", has("email"), userId, workspaceId, EMPTY_EMAIL, (rt, ws) =>
    rt.email.listModule(ws),
  );
  const mailHome = useMailHomeSource(has("inbox"), userId, workspaceId);
  const plateChat = usePlateChatSource(has("on-my-plate"), chatVisible, userId, workspaceId);
  // HW-36: Recent notes (a saved Notes tile opens as it); `context/notes-data.ts`.
  const recentNotes = useRecentNotesSource(hasAny("notes", "recent-notes"), userId, workspaceId);
  const recentLinks = useSource<RecentLinkItem[]>(
    "recent-links",
    hasAny("activity", "recently-linked"),
    userId,
    workspaceId,
    [],
    (rt, ws) => rt.spine.recentLinks({ workspaceId: ws, limit: 20 }),
  );
  const notifications = useSource<NotificationItem[]>(
    "notifications",
    hasAny("activity", "recently-linked", "on-my-plate"),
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
  // HW-22: People to reach reads one source (Needs attention and Reconnect, merged).
  const peopleToReach = useSource<ReachSignals>(
    "people-to-reach",
    has("people-to-reach"),
    userId,
    workspaceId,
    EMPTY_REACH,
    (rt, ws) => rt.contacts.reach({ workspaceId: ws }),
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

  // HW-20: the mail Waiting on lists, from the desktop engine's Follow-ups (a
  // local read, no sync). On the web there's no engine: mail is left out (K10).
  // HW-16: Close the day lists the ones whose reminder is due by tonight.
  const waitingMail = useSource<WaitingMailData>(
    "waiting-mail",
    hasAny("waiting-on", "close-day"),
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

  // HW-16: Close the day's replies owed in chat and today's meetings with no notes.
  const { catchupChat, meetingNotes } = useCloseDayData({
    enabled: has("close-day"),
    // HW-25: Catch up reads the same chat (a saved "chat" tile opens as it).
    catchUp: hasAny("catch-up", "chat"),
    chatVisible,
    userId,
    workspaceId,
    calendar,
    calendarShared,
    waitingMail,
  });

  const hubs = useMemo(() => hubNeeds(layout), [layout]);
  const contactsVisible = useContext(WorkspaceContext)?.modulePermissions.contacts !== "none";
  const hub = useHubSource(hubs, userId, workspaceId, contactsVisible);
  const clientNames = useClientNamesSource(
    has("project-progress"),
    contactsVisible,
    userId,
    workspaceId,
  );
  const pinnedNotes = usePinnedNotesSource(layout, userId, workspaceId);
  const gettingStarted = useGettingStartedSource(
    has("getting-started"),
    layout,
    userId,
    workspaceId,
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
      peopleToReach,
      habits,
      anwBoard,
      weather,
      taskViews,
      viewChannels,
      viewChat,
      waitingMail,
      plateChat,
      catchupChat,
      meetingNotes,
      hub,
      gettingStarted,
      clientNames,
      pinnedNotes,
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
      peopleToReach,
      habits,
      anwBoard,
      weather,
      taskViews,
      viewChannels,
      viewChat,
      waitingMail,
      plateChat,
      catchupChat,
      meetingNotes,
      hub,
      gettingStarted,
      clientNames,
      pinnedNotes,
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

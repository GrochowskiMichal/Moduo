// The "Today" shaper (CAL-7, AC14) — the dashboard widget's pure view model.
// Composes today's timed chips (events + task blocks, the lens), the next-up
// emphasis, and the strip count (unfinished-from-earlier) from raw inputs, so
// the widget stays a thin renderer. Quiet by construction — never red.

import { isOpenTask } from "@contracts/vocabularies";

import { type Task, taskAttentionUserId } from "../tasks/model";
import { resolveAccountHues } from "./accounts";
import { linkLines } from "./event-view";
import {
  type CalendarAccountModel,
  type CalendarEventModel,
  eventChipsInRange,
  eventHue,
} from "./events";
import type { CalendarHue } from "./hue";
import {
  addDays,
  type LensSession,
  type LensTask,
  localDayKey,
  startOfLocalDay,
  taskBlocks,
  visibleRange,
} from "./lens";
import { oneChipPerMeeting } from "./one-meeting";
import { stripItems } from "./strip";
import { splitTeammateEvents } from "./teammates";

export type TodayChip = {
  kind: "event" | "task";
  /** Deep-link id — the taskId for blocks, the eventId for events. */
  entityId: string;
  entityType: "task" | "event";
  title: string;
  startMs: number;
  endMs: number;
  /** Task blocks only — a done block renders checked/quiet. */
  done: boolean;
};

export type TodayView = {
  dayStartMs: number;
  /** Real minutes in today (DST-aware) — the mini-timeline's span. */
  totalMinutes: number;
  /** Now-line position in minutes into today. */
  nowMinutes: number;
  /** Today's timed chips, sorted by start. */
  chips: TodayChip[];
  /** The next-up chip — the first not-yet-ended, not-done chip. */
  next: TodayChip | null;
  /** Upcoming chips (ending after now), capped for the widget. */
  remaining: TodayChip[];
  /** Count of open tasks whose scheduled time already passed (the strip). */
  stripCount: number;
};

export function shapeToday(input: {
  tasks: LensTask[];
  events: CalendarEventModel[];
  weekStartsOn: number;
  now: Date;
  maxRemaining?: number;
}): TodayView {
  const nowMs = input.now.getTime();
  const todayStart = startOfLocalDay(input.now);
  const dayStartMs = todayStart.getTime();
  const dayEndMs = addDays(todayStart, 1).getTime();
  const todayKey = localDayKey(todayStart);

  const range = visibleRange("day", todayStart, {
    weekStartsOn: input.weekStartsOn,
    showWeekends: true,
  });
  const blocks = taskBlocks(input.tasks, range).filter((b) => b.dayKey === todayKey);
  const events = eventChipsInRange(input.events, range).timed.get(todayKey) ?? [];

  const chips: TodayChip[] = [
    ...blocks.map((b) => ({
      kind: "task" as const,
      entityId: b.taskId,
      entityType: "task" as const,
      title: b.title,
      startMs: b.startMs,
      endMs: b.endMs,
      done: b.done,
    })),
    ...events.map((c) => ({
      kind: "event" as const,
      entityId: c.eventId,
      entityType: "event" as const,
      title: c.title,
      startMs: c.startMs,
      endMs: c.endMs,
      done: false,
    })),
  ].sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title));

  const remaining = chips
    .filter((c) => c.endMs > nowMs && !c.done)
    .slice(0, input.maxRemaining ?? 4);

  return {
    dayStartMs,
    totalMinutes: Math.round((dayEndMs - dayStartMs) / 60_000),
    nowMinutes: Math.min(
      Math.max((nowMs - dayStartMs) / 60_000, 0),
      (dayEndMs - dayStartMs) / 60_000,
    ),
    chips,
    next: remaining[0] ?? null,
    remaining,
    stripCount: stripItems(input.tasks, nowMs).length,
  };
}

// ── HW-12 · Home's Today widget (W01, specs/home-widgets.md) ─────────────────
// One day line: your meetings, personal things, focus time, task blocks and
// tasks due at a time. Shaped from the data alone; what's over, on or
// joinable is asked of `now` by the helpers below, so the widget re-asks every
// minute without shaping again.

/** Meetings and personal things sit on their own lanes; blocks and tasks are your work. */
export type DayItemKind = "meeting" | "personal" | "block" | "task";

export type DayItem = {
  /** Unique per item: an event occurrence or a task. */
  key: string;
  kind: DayItemKind;
  entityType: "event" | "task";
  entityId: string;
  title: string;
  /** Its start today (an event from yesterday starts at midnight). */
  startMs: number;
  /** Its end today; null for a task due at a time, which is a point. */
  endMs: number | null;
  /** The second line: place and people, or what the block is. */
  where: string;
  /** Its calendar's colour; null for your own work (focus time, task blocks, tasks). */
  hue: CalendarHue | null;
  /** The meeting's link: Join opens it. */
  joinUrl: string | null;
};

/** The task fields the day line reads. */
export type DayLineTask = LensTask &
  Partial<Pick<Task, "dueOn" | "dueTime" | "creatorUnknown">> &
  Pick<Task, "assigneeId" | "creatorId" | "bucketId">;

export type DayLine = {
  /** Today's items, sorted by start (what's over included: the 8×2 line keeps it). */
  items: DayItem[];
  /** You've connected a calendar of your own (Google, Outlook, CalDAV, a feed). */
  connected: boolean;
};

/** Join shows from this long before a meeting starts. */
export const JOIN_LEAD_MS = 15 * 60_000;
const MINUTE = 60_000;

/** "Jonas Schmidt", "Jonas Schmidt and Ana Nowak", "4 people". */
function peopleLabel(attendees: CalendarEventModel["attendees"]): string {
  const all = attendees ?? [];
  const others = all.filter((a) => !a.self);
  if (others.length === 0) return "";
  if (others.length >= 3) return `${all.length} people`;
  return others.map((a) => a.name || a.email).join(" and ");
}

function eventWhere(event: CalendarEventModel, link: ReturnType<typeof linkLines>): string {
  if (event.kind === "focus") return "Focus time";
  const location = event.location?.trim() ?? "";
  // A link typed into the place is the meeting's link, not a place.
  const place = location && !/^https?:\/\//i.test(location) ? location : (link?.provider ?? "");
  return [place, peopleLabel(event.attendees)].filter(Boolean).join(", ");
}

/** A meeting has a link or other people; anything else on your calendar is personal. */
function eventKind(event: CalendarEventModel, joinUrl: string | null): DayItemKind {
  if (event.kind === "focus") return "block";
  const others = (event.attendees ?? []).some((a) => !a.self);
  return joinUrl || others ? "meeting" : "personal";
}

/** Today at "HH:MM[:SS]" (the task's due time, read in this device's zone). */
function atClock(dayStart: Date, clock: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(clock);
  if (!m) return null;
  const d = new Date(dayStart);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d.getTime();
}

type DayFrame = {
  todayStart: Date;
  todayKey: string;
  range: ReturnType<typeof visibleRange>;
  dayStartMs: number;
};

type DayLineInput = {
  tasks: readonly DayLineTask[];
  events: readonly CalendarEventModel[];
  accounts: readonly CalendarAccountModel[];
  self: string | null;
  /** Teammates' calendars shown to you. */
  shared?: readonly { calendarId: string }[];
  /** Work sessions (TV-D10): each of yours today is a block. */
  sessions?: readonly LensSession[];
  /** Project (bucket) id → name, for "Task in Northwind". */
  projectNames?: ReadonlyMap<string, string>;
  now: Date;
};

/** Your own events today: a teammate's shown calendar leaves, offered holds stay out. */
function eventItems(
  input: DayLineInput,
  liveAccounts: CalendarAccountModel[],
  day: DayFrame,
): DayItem[] {
  const hues = resolveAccountHues(liveAccounts);
  const { mine } = splitTeammateEvents(input.events, input.shared ?? [], input.self);
  const own = oneChipPerMeeting(mine, input.accounts, input.self);
  const byId = new Map(own.map((e) => [e.id, e]));
  const chips = eventChipsInRange(own, day.range).timed.get(day.todayKey) ?? [];
  const items: DayItem[] = [];
  for (const chip of chips) {
    const event = byId.get(chip.eventId);
    if (!event || chip.held) continue;
    const link = linkLines(event);
    const joinUrl = event.kind === "focus" ? null : (link?.url ?? null);
    items.push({
      key: chip.occurrenceKey,
      kind: eventKind(event, joinUrl),
      entityType: "event",
      entityId: chip.eventId,
      title: chip.title || "Untitled",
      // A piece from yesterday starts at midnight; the end stays real (the copy reads it).
      startMs: Math.max(chip.startMs, day.dayStartMs),
      endMs: chip.endMs,
      where: eventWhere(event, link),
      hue: chip.focus ? null : eventHue(chip, hues),
      joinUrl,
    });
  }
  return items;
}

/** Your work sessions today (TV-D10), else a scheduled task's own block. */
function blockItems(
  yours: readonly DayLineTask[],
  input: DayLineInput,
  project: (t: DayLineTask) => string | null,
  day: DayFrame,
): DayItem[] {
  const sessions = input.sessions ? { list: input.sessions, me: input.self } : undefined;
  const byId = new Map(yours.map((t) => [t.id, t]));
  return taskBlocks([...yours], day.range, sessions)
    .filter((block) => block.dayKey === day.todayKey)
    .map((block): DayItem => {
      const t = byId.get(block.taskId);
      const name = t ? project(t) : null;
      return {
        key: `task:${block.blockId}`,
        kind: "block",
        entityType: "task",
        entityId: block.taskId,
        title: block.title,
        startMs: Math.max(block.startMs, day.dayStartMs),
        endMs: block.endMs,
        where: name ? `Task in ${name}` : "Task",
        hue: null,
        joinUrl: null,
      };
    });
}

/** Tasks due today at a time, unless they're already on the line as a block. */
function dueItems(
  yours: readonly DayLineTask[],
  onLine: ReadonlySet<string>,
  project: (t: DayLineTask) => string | null,
  day: DayFrame,
): DayItem[] {
  const items: DayItem[] = [];
  for (const t of yours) {
    if (onLine.has(t.id) || t.dueOn !== day.todayKey || !t.dueTime) continue;
    const startMs = atClock(day.todayStart, t.dueTime);
    if (startMs === null) continue;
    const name = project(t);
    items.push({
      key: `due:${t.id}`,
      kind: "task",
      entityType: "task",
      entityId: t.id,
      title: t.title,
      startMs,
      endMs: null,
      where: name ? `Due, ${name}` : "Due",
      hue: null,
      joinUrl: null,
    });
  }
  return items;
}

/** Open tasks whose attention is yours (assignee, else creator). */
function yourTasks(tasks: readonly DayLineTask[], self: string | null): DayLineTask[] {
  return tasks.filter(
    (t) =>
      !t.deletedAt &&
      isOpenTask(t) &&
      (self === null ||
        taskAttentionUserId({ ...t, creatorUnknown: t.creatorUnknown ?? false }) === self),
  );
}

/**
 * Today's day line for `self`: your own events (a teammate's shown calendar
 * leaves it, one chip per meeting reached through two logins, no offered
 * holds), your work sessions and the timed due dates of open tasks that are
 * yours (`taskAttentionUserId`), sorted by start. An item keeps its real end
 * (a meeting past midnight ends tomorrow); the line clamps it.
 */
export function shapeDayLine(input: DayLineInput): DayLine {
  const todayStart = startOfLocalDay(input.now);
  const day: DayFrame = {
    todayStart,
    todayKey: localDayKey(todayStart),
    range: visibleRange("day", todayStart, { weekStartsOn: 1, showWeekends: true }),
    dayStartMs: todayStart.getTime(),
  };
  const liveAccounts = input.accounts.filter(
    (a) => !a.deletedAt && (input.self === null || !a.ownerId || a.ownerId === input.self),
  );
  const yours = yourTasks(input.tasks, input.self);
  const project = (t: DayLineTask) => input.projectNames?.get(t.bucketId) ?? null;
  const blocks = blockItems(yours, input, project, day);
  const onLine = new Set(blocks.map((b) => b.entityId));
  const items = [
    ...eventItems(input, liveAccounts, day),
    ...blocks,
    ...dueItems(yours, onLine, project, day),
  ];
  items.sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title));
  const connected = liveAccounts.some((a) => a.provider !== "moduo");
  return { items, connected };
}

type Span = Pick<DayItem, "startMs" | "endMs">;

/** Over: ended (a point is over the minute after). */
export function dayItemOver(item: Span, nowMs: number): boolean {
  return (item.endMs ?? item.startMs + MINUTE) <= nowMs;
}

/** On now: started and not ended. A point is never "on". */
export function dayItemLive(item: Span, nowMs: number): boolean {
  return item.endMs !== null && item.startMs <= nowMs && nowMs < item.endMs;
}

/** Join: a meeting with a link that's on, or starts within 15 minutes. */
export function canJoin(item: DayItem, nowMs: number): boolean {
  if (!item.joinUrl || item.endMs === null) return false;
  return item.startMs - nowMs <= JOIN_LEAD_MS && nowMs < item.endMs;
}

/** The first meeting that starts after now; null when none is left. */
export function nextMeeting(items: readonly DayItem[], nowMs: number): DayItem | null {
  return items.find((i) => i.kind === "meeting" && i.startMs > nowMs) ?? null;
}

/** "In 50 min", "In 1 h 20 min", "In 2 h", or "Now" once it has started. */
export function startsInLabel(item: Span, nowMs: number): string {
  const mins = Math.ceil((item.startMs - nowMs) / MINUTE);
  if (mins <= 0) return "Now";
  if (mins < 60) return `In ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `In ${h} h ${m} min` : `In ${h} h`;
}

/** The 8×2 line's hours: 08:00 to 21:00, widened to the whole hour around anything outside. */
export function dayLineHours(items: readonly Span[]): { from: number; to: number } {
  let from = 8;
  let to = 21;
  for (const item of items) {
    const start = new Date(item.startMs);
    from = Math.min(from, start.getHours());
    const endMs = item.endMs ?? item.startMs;
    const end = new Date(endMs);
    const endHour = end.getHours() + (end.getMinutes() > 0 || end.getSeconds() > 0 ? 1 : 0);
    // An end at midnight, or on a later day, is the day's end.
    const later = localDayKey(end) !== localDayKey(start);
    to = Math.max(to, later ? 24 : endHour);
  }
  return { from, to };
}

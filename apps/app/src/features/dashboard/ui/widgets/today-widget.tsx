// HW-12 — Today (W01, specs/home-widgets.md AC1–AC5): your day on one line.
// Meetings, personal things, focus time, task blocks and tasks due at a time,
// shaped by `features/calendar/today.ts` (`shapeDayLine`). Frames: the studio's
// `todayW` / `todayLine` (studio-group1.js).
//
//   2×2, 4×2   a list from now on (what's over drops off, H65): two lines per
//              item while they fit, else one. Join on a meeting that's on or
//              starts within 15 minutes.
//   4×2 wide   from 860 px inside: the next meeting large on the left with its
//              countdown and Join (H56 a), the rest beside it.
//   8×2        one line through the day, hours across, a lane per kind, what's
//              over kept and dimmed (H64); the next meeting moves left from
//              1,480 px inside.
//
// "Now" re-asks the clock every minute (useMinuteTick) without re-shaping the
// day, and nothing animates. Join is a one-step control: it opens the link and
// never expands the tile; ⇧⌘J joins from Home.

import { Video } from "lucide-react";
import { type ReactNode, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { hueAttrs } from "@/features/calendar/hue";
import { startOfLocalDay } from "@/features/calendar/lens";
import {
  canJoin,
  type DayItem,
  dayItemLive,
  dayItemOver,
  dayLineHours,
  type DayLineInput,
  nextMeeting,
  shapeDayLine,
  startsInLabel,
} from "@/features/calendar/today";
import { formatHourLabel, formatTimeOfDay } from "@/features/calendar/ui/time-format";
import { useMinuteTick } from "@/features/calendar/ui/use-minute-tick";
import { openExternalHttpUrl } from "@/lib/external-url";
import { useAppHotkeys } from "@/lib/hotkeys";
import { formatShortTime, formatWeekdayDate } from "@/lib/time-format";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import {
  fitRows,
  Keep,
  MoreLine,
  ROW_FOCUS_RING,
  type RowVariant,
  SourceGate,
  SPLIT_GUTTER,
  Tile,
  TileList,
  TileRow,
  TileRowControl,
  useRowClick,
  useRowHeights,
  useTileActions,
  useTileLayout,
  WidgetState,
} from "../../kit";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";

const NAME = "Today";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The studio's `calEmpty`: a calendar page and a small sun. */
const CAL_EMPTY = (
  <>
    <g
      className="text-subtle-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="16" y="14" width="52" height="46" rx="4" />
      <path d="M16 26h52M30 8v10M54 8v10" />
    </g>
    <g
      className="text-muted-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
    >
      <circle cx="72" cy="50" r="7" />
      <path d="M72 37v3M72 60v3M59 50h3M82 50h3M63 41l2 2M79 57l2 2M63 59l2-2M79 43l2-2" />
    </g>
  </>
);

/** The studio's `calConnect`: a calendar page with a plus. */
export const CAL_CONNECT = (
  <>
    <g
      className="text-subtle-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="14" y="14" width="52" height="44" rx="4" />
      <path d="M14 26h52M28 8v10M52 8v10M24 36h8M36 36h8M48 36h8M24 46h8M36 46h8" />
    </g>
    <circle
      className="fill-card text-muted-foreground"
      cx="70"
      cy="54"
      r="11"
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <path
      className="text-muted-foreground"
      d="M70 49v10M65 54h10"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
    />
  </>
);

const openItem = (item: DayItem) => openEntity(item.entityType, item.entityId);
const openCalendar = () => openModuleRoute("/calendar");

/** Open a meeting's link in a new tab. */
export function joinMeeting(url: string): void {
  openExternalHttpUrl(url);
}

/** An all-day event's time (Agenda, HW-51). */
const ALL_DAY = "All day";

/** "11:30 to 12:00"; a task due at a time is its time alone; an all-day event "All day". */
function timeRange(item: DayItem): string {
  if (item.allDay) return ALL_DAY;
  const start = formatTimeOfDay(item.startMs);
  return item.endMs === null ? start : `${start} to ${formatTimeOfDay(item.endMs)}`;
}

/** The title row's date: "Mon, Dec 14". */
function TitleDate({ nowMs }: { nowMs: number }) {
  return (
    <span className="text-xs font-medium text-subtle-foreground tabular-nums">
      <Keep>{formatWeekdayDate(nowMs, new Date(nowMs))}</Keep>
    </span>
  );
}

function JoinButton({ item, shortcut = true }: { item: DayItem; shortcut?: boolean }) {
  const url = item.joinUrl;
  if (!url) return null;
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label={`Join ${item.title}`}
      aria-keyshortcuts={shortcut ? "Meta+Shift+J" : undefined}
      onClick={() => joinMeeting(url)}
    >
      <Video />
      <Keep>Join</Keep>
    </Button>
  );
}

/** On now: the studio's dot in the ring colour. */
function LiveDot() {
  return <span aria-hidden="true" className="mr-1.5 size-1.5 shrink-0 rounded-full bg-ring" />;
}

/** A task due at a time: the ring Focus draws for a task. */
function TaskRing() {
  return (
    <span
      aria-hidden="true"
      className="size-3.5 shrink-0 rounded-full border-2 border-muted-foreground"
    />
  );
}

/** The 3 px bar in the item's calendar colour; your own work is neutral. */
function CalendarBar({ item }: { item: DayItem }) {
  const hue = item.hue ? hueAttrs(item.hue) : null;
  return (
    <span
      aria-hidden="true"
      {...(hue ?? {})}
      className={cn(
        "my-1 w-0.75 shrink-0 self-stretch rounded-full",
        hue ? "cal-swatch" : "bg-subtle-foreground",
      )}
    />
  );
}

type RowProps = {
  item: DayItem;
  variant: RowVariant;
  nowMs: number;
  onOpen: (item: DayItem) => void;
  /** What's over, in the expanded view: dimmed. */
  dim?: boolean;
  /** The row the tile was clicked on (H26 a). */
  highlight?: boolean;
  /** Join announces ⇧⌘J; off where Today's key isn't bound (Up next, HW-13). */
  shortcut?: boolean;
};

/** The row's words: the title, and on two lines what's on or where it is. */
function RowText({ item, lines, nowMs }: { item: DayItem; lines: 1 | 2; nowMs: number }) {
  const live = dayItemLive(item, nowMs);
  const task = item.kind === "task" ? <TaskRing /> : null;
  if (lines === 1) {
    return (
      <>
        {task}
        <span className="flex min-w-0 flex-1 items-center text-base text-foreground">
          {live ? <LiveDot /> : null}
          <span className="truncate">{item.title}</span>
        </span>
      </>
    );
  }
  const left = live && item.endMs !== null ? Math.ceil((item.endMs - nowMs) / MINUTE) : 0;
  const sub = live ? `Now, ${left} min left` : item.where || timeRange(item);
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="flex min-w-0 items-center gap-2 text-base leading-5 text-foreground">
        {task}
        <span className="truncate">{item.title}</span>
      </span>
      <span
        className={cn(
          "flex min-w-0 items-center text-xs leading-5",
          live ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {live ? <LiveDot /> : null}
        <span className="truncate">{sub}</span>
      </span>
    </span>
  );
}

/** One item: its time, its calendar's bar, the title and, while it's on or soon, Join. */
export function DayRow({ item, variant, nowMs, onOpen, dim, highlight, shortcut }: RowProps) {
  const rowClick = useRowClick();
  const live = dayItemLive(item, nowMs);
  return (
    <TileRow
      height={variant.height}
      label={item.title}
      onClick={rowClick(item.key, () => onOpen(item))}
      className={cn(live && "bg-state-hover", highlight && "bg-state-active", dim && "opacity-45")}
    >
      <span
        className={cn(
          "w-11 shrink-0 text-xs leading-5 text-muted-foreground tabular-nums",
          variant.lines === 2 && "h-10",
        )}
      >
        {/* The gutter drops AM / PM (the day reads in order); the time range has it. */}
        <Keep>{item.allDay ? ALL_DAY : formatShortTime(item.startMs)}</Keep>
      </span>
      <CalendarBar item={item} />
      <RowText item={item} lines={variant.lines === 1 ? 1 : 2} nowMs={nowMs} />
      {canJoin(item, nowMs) ? (
        <TileRowControl>
          <JoinButton item={item} shortcut={shortcut} />
        </TileRowControl>
      ) : null}
    </TileRow>
  );
}

/**
 * The next meeting, large on the left (H56 a): its countdown, time, place and
 * Join. Agenda (HW-51) names a later day instead of the countdown (`label`),
 * and its Join leaves ⇧⌘J to Today (`shortcut`).
 */
export function NextColumn({
  item,
  nowMs,
  label,
  shortcut = true,
}: {
  item: DayItem;
  nowMs: number;
  label?: string;
  shortcut?: boolean;
}) {
  const layout = useTileLayout();
  return (
    <div
      data-testid="today-next"
      className="flex min-h-0 shrink-0 flex-col"
      // The column's width is geometry from the tile's layout.
      style={{ width: layout.leftWidth }}
    >
      <Eyebrow>
        <Keep>{label ?? startsInLabel(item, nowMs)}</Keep>
      </Eyebrow>
      <p className="mt-2 line-clamp-3 text-2xl text-foreground">{item.title}</p>
      <p className="mt-2 text-xs text-muted-foreground tabular-nums">
        <Keep>{timeRange(item)}</Keep>
      </p>
      {item.where ? (
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.where}</p>
      ) : null}
      {item.joinUrl ? (
        <div className="mt-4 flex">
          <JoinButton item={item} shortcut={shortcut} />
        </div>
      ) : null}
    </div>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

type ViewProps = {
  items: DayItem[];
  nowMs: number;
  stale?: ReactNode;
  onOpen: (item: DayItem) => void;
};

/** Rows from the top, the richest that fit every item, else whole rows and "N more". */
function Rows({ items, nowMs, stale, onOpen, room }: ViewProps & { room: number }) {
  const layout = useTileLayout();
  const rows = useRowHeights();
  const one: RowVariant = { lines: 1, height: rows.one };
  const two: RowVariant = { lines: 2, height: rows.two };
  let fit = fitRows(items.length, room, [two, one], { columns: 1 });
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0) fit = fitRows(items.length, room, [one]);
  const shown = Math.max(1, fit.shown);
  return (
    <TileList>
      {items.slice(0, shown).map((item) => (
        <DayRow key={item.key} item={item} variant={fit.variant} nowMs={nowMs} onOpen={onOpen} />
      ))}
      <StaleLine stale={stale} />
      <MoreLine count={fit.more} name={layout.title ? undefined : NAME} />
    </TileList>
  );
}

/** 2×2 and 4×2: the list from now on. */
function ListView(props: ViewProps) {
  const layout = useTileLayout();
  return (
    <Tile name={NAME} right={<TitleDate nowMs={props.nowMs} />}>
      <Rows {...props} room={layout.inner.height - (props.stale ? 20 : 0)} />
    </Tile>
  );
}

/** 4×2 from 860 px inside: the next meeting on the left, the rest of the day beside it. */
function SplitView(props: ViewProps) {
  const layout = useTileLayout();
  const next = nextMeeting(props.items, props.nowMs) ?? props.items[0];
  const rest = props.items.filter((i) => i !== next);
  return (
    <Tile name={NAME} right={<TitleDate nowMs={props.nowMs} />}>
      <NextColumn item={next} nowMs={props.nowMs} />
      {rest.length > 0 ? (
        <Rows {...props} items={rest} room={layout.inner.height - (props.stale ? 20 : 0)} />
      ) : (
        <TileList>
          <StaleLine stale={props.stale} />
        </TileList>
      )}
    </Tile>
  );
}

// ── The day line (8×2, H64) ──────────────────────────────────────────────────

const HEAD = 22;
const LANE_MIN = 52;
const LANE_MAX = 112;
/** From this tall inside, each lane names itself and items sit under the name. */
const TALL = 300;
const LANE_NAME_H = 18;
/** The next meeting moves left only while the line keeps its room. */
const LINE_LEFT_MIN = 1480;
/** A label needs this much room to the next item. */
const LABEL_MIN = 36;
const LABEL_ROOMY = 120;
const POINT_W = 14;

const LANES: readonly { name: string; holds: (item: DayItem) => boolean }[] = [
  { name: "Meetings", holds: (i) => i.kind === "meeting" },
  { name: "Personal", holds: (i) => i.kind === "personal" },
  { name: "Your work", holds: (i) => i.kind === "block" || i.kind === "task" },
];

function LineItem({
  item,
  nowMs,
  left,
  top,
  barWidth,
  labelWidth,
  lane,
  tall,
  onOpen,
}: {
  item: DayItem;
  nowMs: number;
  left: number;
  top: number;
  barWidth: number;
  labelWidth: number;
  lane: number;
  tall: boolean;
  onOpen: (item: DayItem) => void;
}) {
  const rowClick = useRowClick();
  const past = dayItemOver(item, nowMs);
  const hue = item.hue ? hueAttrs(item.hue) : null;
  return (
    <button
      type="button"
      data-line-item=""
      data-past={String(past)}
      aria-label={item.title}
      onClick={rowClick(item.key, () => onOpen(item))}
      className={cn(
        "absolute grid gap-1.5 rounded-sm text-left",
        ROW_FOCUS_RING,
        past && "opacity-45",
      )}
      // Where the item sits on the line is geometry from the hours.
      style={{ left, top }}
    >
      {item.kind === "task" ? (
        <span
          aria-hidden="true"
          className="-mt-1 size-3.5 rounded-full border-2 border-muted-foreground"
        />
      ) : (
        <span
          aria-hidden="true"
          {...(hue ?? {})}
          className={cn("block h-1.5 rounded-full", hue ? "cal-swatch" : "bg-muted-foreground")}
          style={{ ...hue?.style, width: barWidth }}
        />
      )}
      {labelWidth >= LABEL_MIN ? (
        <LineLabel item={item} nowMs={nowMs} width={labelWidth} lane={lane} tall={tall} />
      ) : null}
    </button>
  );
}

/** An item's words under its bar: title, then time and place while there's room. */
function LineLabel({
  item,
  nowMs,
  width,
  lane,
  tall,
}: {
  item: DayItem;
  nowMs: number;
  width: number;
  lane: number;
  tall: boolean;
}) {
  const roomy = width >= LABEL_ROOMY;
  const showTime = roomy || (tall && width >= 48);
  return (
    <span className="grid gap-px overflow-hidden" style={{ width }}>
      <span className="flex min-w-0 items-center text-xs leading-4 font-medium text-foreground">
        {dayItemLive(item, nowMs) ? <LiveDot /> : null}
        <span className="truncate">{item.title}</span>
      </span>
      {showTime ? (
        <span className="text-2xs leading-4 text-muted-foreground tabular-nums">
          <Keep>{roomy ? timeRange(item) : formatTimeOfDay(item.startMs)}</Keep>
        </span>
      ) : null}
      {lane >= 96 && roomy && item.where ? (
        <span className="truncate text-2xs leading-4 text-subtle-foreground">{item.where}</span>
      ) : null}
    </span>
  );
}

function DayLine({
  items,
  nowMs,
  width,
  height,
  onOpen,
}: {
  items: DayItem[];
  nowMs: number;
  width: number;
  height: number;
  onOpen: (item: DayItem) => void;
}) {
  const { from, to } = dayLineHours(items);
  // Local clock hours, so a day with a clock change still spans its hours.
  const atHour = (h: number) => new Date(nowMs).setHours(h, 0, 0, 0);
  const startMs = atHour(from);
  const endMs = atHour(to);
  const x = (ms: number) => ((Math.min(ms, endMs) - startMs) / (endMs - startMs)) * width;
  const lanes = LANES.map((l) => ({ name: l.name, items: items.filter(l.holds) })).filter(
    (l) => l.items.length > 0,
  );
  const tall = height >= TALL;
  const lane = Math.min(
    LANE_MAX,
    Math.max(LANE_MIN, Math.floor((height - HEAD) / Math.max(1, lanes.length))),
  );
  const lineH = HEAD + lanes.length * lane;
  const hourCount = to - from;
  const step = width / hourCount < 64 ? 2 : 1;
  const hours = Array.from({ length: hourCount }, (_, i) => from + i).filter(
    (h) => (h - from) % step === 0,
  );
  const nowX = x(nowMs);
  return (
    <div
      data-testid="today-line"
      className="relative shrink-0"
      // The line's size is geometry from the tile.
      style={{ width, height: lineH }}
    >
      {hours.map((h) => (
        <span
          key={h}
          className="absolute top-0 border-l border-hairline pl-1 text-2xs leading-4 text-subtle-foreground tabular-nums"
          style={{ left: x(atHour(h)), height: lineH }}
        >
          <Keep>{formatHourLabel(h)}</Keep>
        </span>
      ))}
      {lanes.map((l, li) => {
        const top = HEAD + li * lane;
        return (
          <div key={l.name}>
            {l.items.map((item, i) => {
              const point = item.endMs === null;
              const left = point
                ? Math.min(x(item.startMs), width - POINT_W)
                : Math.max(0, x(item.startMs));
              const barWidth = point
                ? 0
                : Math.max(6, x(item.endMs ?? item.startMs) - x(item.startMs) - 2);
              const following = l.items[i + 1];
              const nextX = following ? x(following.startMs) : width;
              const labelWidth = Math.max(0, Math.min(nextX - left - 10, width - left));
              return (
                <LineItem
                  key={item.key}
                  item={item}
                  nowMs={nowMs}
                  left={left}
                  top={top + (tall ? LANE_NAME_H : 0)}
                  barWidth={Math.min(barWidth, width - left)}
                  labelWidth={labelWidth}
                  lane={lane}
                  tall={tall}
                  onOpen={onOpen}
                />
              );
            })}
            {tall ? (
              <Eyebrow
                tone="muted"
                className="absolute left-0 bg-card pr-2 leading-4"
                style={{ top }}
              >
                {l.name}
              </Eyebrow>
            ) : null}
          </div>
        );
      })}
      {nowX >= 0 && nowX <= width ? (
        <div
          aria-hidden="true"
          className="absolute w-px bg-ring"
          style={{ left: nowX, top: HEAD - 4, height: lanes.length * lane }}
        >
          <span className="absolute -top-0.75 -left-0.75 size-1.75 rounded-full bg-ring" />
        </div>
      ) : null}
    </div>
  );
}

/** 8×2: one line through the day; the next meeting on the left from 1,480 px inside. */
function LineView({ items, nowMs, stale, onOpen }: ViewProps) {
  const layout = useTileLayout();
  const next = nextMeeting(items, nowMs);
  const left = layout.inner.width >= LINE_LEFT_MIN && next !== null;
  const width = layout.inner.width - (left ? layout.leftWidth + SPLIT_GUTTER : 0);
  const height = layout.inner.height - (stale ? 20 : 0);
  return (
    <Tile name={NAME} right={<TitleDate nowMs={nowMs} />}>
      {left && next ? <NextColumn item={next} nowMs={nowMs} /> : null}
      <div className="flex min-h-0 min-w-0 flex-col">
        <DayLine items={items} nowMs={nowMs} width={width} height={height} onOpen={onOpen} />
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

// ── States and the body ─────────────────────────────────────────────────────

function StateTile({
  nowMs,
  stale,
  children,
}: {
  nowMs?: number;
  stale?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Tile name={NAME} right={nowMs === undefined ? undefined : <TitleDate nowMs={nowMs} />}>
      <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
        <div className="min-h-0 flex-1">{children}</div>
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/**
 * No calendar of your own and nothing on today: connect one. Agenda (HW-51)
 * draws it without Today's line about tasks (`detail` empty).
 */
export function TodayNotConnected({
  onConnect = openCalendar,
  detail = "Meetings join your tasks on one line",
}: {
  onConnect?: () => void;
  detail?: string;
}) {
  return (
    <WidgetState
      kind="notConnected"
      title="Connect your calendar"
      detail={detail || undefined}
      illustration={CAL_CONNECT}
      action={
        <Button type="button" variant="secondary" size="sm" onClick={onConnect}>
          <Keep>Connect a calendar</Keep>
        </Button>
      }
    />
  );
}

/** Nothing (else) on today, with the calendar drawing. */
export function TodayEmpty({ title }: { title: string }) {
  return <WidgetState kind="empty" title={title} illustration={CAL_EMPTY} />;
}

export type TodayBodyProps = {
  size: WidgetSize;
  /** Today's items, what's over included (`shapeDayLine`). */
  items: DayItem[];
  /** You've connected a calendar of your own. */
  connected: boolean;
  nowMs: number;
  /** "Updated 10:31" when the calendar's last read failed. */
  stale?: ReactNode;
  /** Open an item in its module (⌘-click, or a click in the expanded view). */
  onOpen?: (item: DayItem) => void;
  /** Connect a calendar. */
  onConnect?: () => void;
};

/** Today's tile, drawn from shaped data: pure, for stories and tests. */
export function TodayBody({
  size,
  items,
  connected,
  nowMs,
  stale,
  onOpen = openItem,
  onConnect = openCalendar,
}: TodayBodyProps) {
  const layout = useTileLayout();
  if (!connected && items.length === 0) {
    return (
      <StateTile stale={stale}>
        <TodayNotConnected onConnect={onConnect} />
      </StateTile>
    );
  }
  const upcoming = items.filter((i) => !dayItemOver(i, nowMs));
  if (upcoming.length === 0) {
    return (
      <StateTile nowMs={nowMs} stale={stale}>
        <TodayEmpty title="Nothing else today" />
      </StateTile>
    );
  }
  if (size === "8x2") return <LineView items={items} nowMs={nowMs} stale={stale} onOpen={onOpen} />;
  if (layout.split) {
    return <SplitView items={upcoming} nowMs={nowMs} stale={stale} onOpen={onOpen} />;
  }
  return <ListView items={upcoming} nowMs={nowMs} stale={stale} onOpen={onOpen} />;
}

// ── Data ────────────────────────────────────────────────────────────────────

/**
 * What a day line is shaped from for the signed-in person, new when the data
 * or the day changes (not the minute: "now" is asked of the shape per
 * render). Today and Agenda (HW-51) shape it; `source` is the calendar's.
 */
export function useDayLineInput() {
  const tasks = useDashboardSource("tasks");
  const calendar = useDashboardSource("calendar");
  const shared = useDashboardSource("calendarShared");
  const sessions = useDashboardSource("taskSessions");
  const { userId } = useAuth();
  const nowMs = useMinuteTick();
  const dayStart = startOfLocalDay(new Date(nowMs)).getTime();
  const buckets = tasks.data.buckets;
  const projectNames = useMemo(() => new Map(buckets.map((b) => [b.id, b.name])), [buckets]);
  const input = useMemo<DayLineInput>(
    () => ({
      tasks: tasks.data.tasks,
      events: calendar.data.events,
      accounts: calendar.data.accounts,
      self: userId,
      shared: shared.data,
      sessions: sessions.data,
      projectNames,
      now: new Date(dayStart),
    }),
    [
      tasks.data.tasks,
      calendar.data.events,
      calendar.data.accounts,
      userId,
      shared.data,
      sessions.data,
      projectNames,
      dayStart,
    ],
  );
  // Until teammates' calendars are known, their events could pass for yours.
  const source = useMemo(
    () => ({ ...calendar, loading: calendar.loading || shared.loading }),
    [calendar, shared.loading],
  );
  return { input, nowMs, source };
}

/** Today's line for the signed-in person, re-shaped when the data or the day changes. */
export function useTodayLine() {
  const { input, nowMs, source } = useDayLineInput();
  const line = useMemo(() => shapeDayLine(input), [input]);
  return { line, nowMs, source };
}

/** The Home tile: shaped data through the calendar source's states. */
export function TodayWidget({ size }: WidgetComponentProps) {
  const { line, nowMs, source } = useTodayLine();
  const joinUrl = line.items.find((i) => canJoin(i, nowMs))?.joinUrl ?? null;
  useAppHotkeys({
    "home.join": () => {
      if (!joinUrl) return false;
      joinMeeting(joinUrl);
    },
  });
  return (
    <SourceGate
      source={source}
      tile={{ name: NAME }}
      isEmpty={false}
      empty={{ title: "Nothing else today" }}
      errorTitle="Couldn't load your calendar"
      now={new Date(nowMs)}
    >
      {(stale) => (
        <TodayBody
          size={size}
          items={line.items}
          connected={line.connected}
          nowMs={nowMs}
          stale={stale}
        />
      )}
    </SourceGate>
  );
}

// HW-52 — W04 Month's drawing (studio-group5.js `monthW`, `monthGrid`,
// `expanded5`), on the kit. Pure view: the weeks and events come from
// `features/calendar/month.ts`, every click from the caller, so stories draw
// it with fixture days.
//
//   Dots      Monday first, today filled, past days muted; a busy day carries
//             up to three dots, one per event (H82 a). Up to 2560 px windows.
//   Titles    days at least 96×64 px show their events' titles, each with its
//             calendar's bar, and "N more" when they don't all fit (3440).
//   Beside    a tile wider than 1.7 times its height puts a day's events
//             beside the month: today by default, the day under the pointer
//             (5120). Today's list starts from now.
//
// The title row is the month, with back and forward; the title opens Calendar
// there. A click on a day expands Month with that day beside it (H21 b);
// ⌘-click opens Calendar on it. The neighbours' days are drawn, quiet, and do
// nothing. Nothing animates.

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type MouseEvent, type ReactNode, useMemo, useState } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import { hueAttrs } from "@/features/calendar/hue";
import {
  busyDots,
  dayTitles,
  type MonthDay,
  type MonthDayList,
  type MonthEvent,
  type MonthKey,
  monthLabel,
  monthLayout,
  weekdayHeads,
} from "@/features/calendar/month";
import { type DayItem, dayItemOver } from "@/features/calendar/today";
import { cn } from "@/lib/utils";

import {
  fitRows,
  Keep,
  MoreLine,
  ROW_FOCUS_RING,
  type RowVariant,
  Tile,
  TileList,
  TileRow,
  useRowClick,
  useRowHeights,
  useTileLayout,
} from "../../kit";
import { DayRow } from "./today-widget";

export const MONTH_NAME = "Month";
export const MONTH_ERROR = "Couldn't load your calendar";

/** Room under the month for the stale line, px. */
const STALE_H = 20;
/** A day's label over its list, px (the studio's `glab`). */
const LABEL_H = 28;
/** Stable keys for the weekday heads: narrow heads repeat (T, S). */
const WEEKDAY_IDS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
/** A day cell shorter than this (a six-week month in a small window) packs its dots closer. */
const ROOMY_CELL = 32;

const longDay = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const shortDay = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

/** "Wednesday, December 16, 3 events": what a day says to assistive tech. */
function dayLabel(day: MonthDay, count: number): string {
  const [y, m, d] = day.key.split("-").map(Number);
  const date = longDay.format(new Date(y, m - 1, d));
  if (count === 0) return date;
  return `${date}, ${count} ${count === 1 ? "event" : "events"}`;
}

/** "Wednesday, December 16" (the expanded view's day) or "Wed, Dec 16" (beside the tile). */
export function dayHeading(key: string, todayKey: string, long: boolean): string {
  const [y, m, d] = key.split("-").map(Number);
  const text = (long ? longDay : shortDay).format(new Date(y, m - 1, d));
  return key === todayKey ? `Today, ${text}` : text;
}

// ── The title row ───────────────────────────────────────────────────────────

export type MonthSteps = {
  canBack: boolean;
  canForward: boolean;
  onStep: (dir: 1 | -1) => void;
};

/** Back and forward: the body's own controls, they never expand the tile. */
export function MonthArrows({ canBack, canForward, onStep }: MonthSteps) {
  return (
    <span className="-mt-1 flex items-center gap-0.5">
      <IconButton
        icon={ChevronLeft}
        label="Previous month"
        disabled={!canBack}
        onClick={() => onStep(-1)}
      />
      <IconButton
        icon={ChevronRight}
        label="Next month"
        disabled={!canForward}
        onClick={() => onStep(1)}
      />
    </span>
  );
}

// ── The month ───────────────────────────────────────────────────────────────

/** The 3 px bar in an event's calendar colour; focus time is neutral. */
function EventBar({ hue, className }: { hue: MonthEvent["hue"]; className?: string }) {
  const attrs = hue ? hueAttrs(hue) : null;
  return (
    <span
      aria-hidden="true"
      {...(attrs ?? {})}
      className={cn(
        "w-0.75 shrink-0 rounded-full",
        attrs ? "cal-swatch" : "bg-subtle-foreground",
        className,
      )}
    />
  );
}

/** The number's colour: filled for today, muted before it, quiet for the neighbours'. */
function numberTone(day: MonthDay): string {
  if (day.today) return "bg-foreground font-semibold text-card";
  if (!day.inMonth) return "text-subtle-foreground";
  return day.past ? "text-muted-foreground" : "text-foreground";
}

/** The day's number. */
function DayNumber({ day, big, titles }: { day: MonthDay; big: boolean; titles: boolean }) {
  return (
    <span
      className={cn(
        "flex h-5.5 min-w-5.5 shrink-0 items-center justify-center rounded-full px-1 leading-none tabular-nums",
        big ? "text-sm" : "text-xs",
        titles && "-ml-1 mb-0.5 self-start",
        numberTone(day),
      )}
    >
      <Keep>{day.date}</Keep>
    </span>
  );
}

/** Up to three dots, one per event (H82 a). */
function Dots({ count, past }: { count: number; past: boolean }) {
  const n = busyDots(count);
  if (n === 0) return null;
  return (
    <span aria-hidden="true" className="flex h-1 shrink-0 gap-0.75">
      {Array.from({ length: n }, (_, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: identical dots, the count is their identity
          key={i}
          className={cn(
            "size-1 rounded-full",
            past ? "bg-subtle-foreground" : "bg-muted-foreground",
          )}
        />
      ))}
    </span>
  );
}

/** A big day's events as titles, each with its calendar's bar; "N more" when they don't fit. */
function Titles({ events, height, past }: { events: MonthEvent[]; height: number; past: boolean }) {
  const { shown, more } = dayTitles(events.length, height);
  const tone = past ? "text-subtle-foreground" : "text-foreground";
  return (
    <>
      {events.slice(0, shown).map((e) => (
        <span key={e.key} className={cn("flex h-4 shrink-0 items-center gap-1.25", tone)}>
          <EventBar hue={e.hue} className="h-2.5" />
          <span className="min-w-0 truncate text-2xs leading-4">{e.title}</span>
        </span>
      ))}
      {more > 0 ? (
        <span className="h-4 shrink-0 text-2xs leading-4 text-subtle-foreground">
          <Keep>{`${more} more`}</Keep>
        </span>
      ) : null}
    </>
  );
}

export type MonthGridProps = {
  weeks: readonly MonthDay[][];
  byDay: ReadonlyMap<string, MonthEvent[]>;
  width: number;
  height: number;
  /** Days show their events' titles (at least 96×64 px each); else dots. */
  titles: boolean;
  /** "Mon" heads; else "M". */
  shortHeads: boolean;
  /** The day the pointer is on (stories draw the studio's hover frame with it). */
  hoverKey?: string | null;
  /** The day shown beside the month (the expanded view). */
  selectedKey?: string | null;
  onDay: (day: MonthDay, e: MouseEvent) => void;
  /** The pointer or focus on a day; null when it leaves the month. */
  onHover?: (key: string | null) => void;
};

/** The month: weekday heads, then its four to six weeks. */
export function MonthGrid({
  weeks,
  byDay,
  width,
  height,
  titles,
  shortHeads,
  hoverKey,
  selectedKey,
  onDay,
  onHover,
}: MonthGridProps) {
  const heads = useMemo(() => weekdayHeads(shortHeads), [shortHeads]);
  const cellH = (height - 20) / Math.max(1, weeks.length);
  const roomy = cellH >= ROOMY_CELL;
  return (
    <div
      data-testid="month-grid"
      className="flex shrink-0 flex-col"
      // The month's size is geometry from the tile's room, not a design value.
      style={{ width: Math.floor(width), height: Math.floor(height) }}
      onMouseLeave={() => onHover?.(null)}
    >
      <div className="grid h-5 shrink-0 grid-cols-7" aria-hidden="true">
        {heads.map((h, i) => (
          <span
            key={WEEKDAY_IDS[i]}
            className="flex items-center justify-center text-2xs whitespace-nowrap text-subtle-foreground"
          >
            {h}
          </span>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0].key} className="grid min-h-0 flex-1 grid-cols-7">
          {week.map((day) => {
            const events = day.inMonth ? (byDay.get(day.key) ?? []) : [];
            const cell = cn(
              "flex min-w-0 flex-col overflow-hidden",
              titles
                ? "items-stretch gap-0.5 border-t border-border px-1.5 pt-1"
                : cn("items-center rounded-md", roomy ? "gap-0.75 pt-0.75" : "gap-0.5"),
            );
            if (!day.inMonth) {
              return (
                <div key={day.key} aria-hidden="true" className={cell}>
                  <DayNumber day={day} big={shortHeads} titles={titles} />
                </div>
              );
            }
            return (
              <button
                key={day.key}
                type="button"
                aria-label={dayLabel(day, events.length)}
                aria-current={day.today ? "date" : undefined}
                aria-pressed={selectedKey === undefined ? undefined : selectedKey === day.key}
                onClick={(e) => onDay(day, e)}
                onMouseEnter={() => onHover?.(day.key)}
                onFocus={() => onHover?.(day.key)}
                className={cn(
                  cell,
                  "text-left hover:rounded-md hover:bg-state-hover",
                  ROW_FOCUS_RING,
                  "focus-visible:ring-inset",
                  hoverKey === day.key && "rounded-md bg-state-hover",
                  selectedKey === day.key && "rounded-md bg-state-active",
                )}
              >
                <DayNumber day={day} big={shortHeads} titles={titles} />
                {titles ? (
                  <Titles events={events} height={cellH} past={day.past} />
                ) : (
                  <Dots count={events.length} past={day.past} />
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ── A day's list (beside the month, and the expanded view) ──────────────────

type ListRow = { kind: "allDay"; event: MonthEvent } | { kind: "timed"; item: DayItem };

/** An all-day event: "All day" in the time column, its calendar's bar, the title. */
function AllDayRow({
  event,
  variant,
  onOpen,
  highlight,
}: {
  event: MonthEvent;
  variant: RowVariant;
  onOpen: (eventId: string) => void;
  highlight?: boolean;
}) {
  const rowClick = useRowClick();
  return (
    <TileRow
      height={variant.height}
      label={event.title}
      onClick={rowClick(event.key, () => onOpen(event.eventId))}
      className={cn(highlight && "bg-state-active")}
    >
      <span
        className={cn(
          "w-11 shrink-0 text-xs leading-5 whitespace-nowrap text-muted-foreground",
          variant.lines === 2 && "h-10",
        )}
      >
        <Keep>All day</Keep>
      </span>
      <EventBar hue={event.hue} className="my-1 self-stretch" />
      <span className="min-w-0 flex-1 truncate text-base leading-5 text-foreground">
        {event.title}
      </span>
    </TileRow>
  );
}

function rowsOf(list: MonthDayList, nowMs: number, fromNow: boolean): ListRow[] {
  const timed = fromNow ? list.items.filter((i) => !dayItemOver(i, nowMs)) : list.items;
  return [
    ...list.allDay.map((event) => ({ kind: "allDay" as const, event })),
    ...timed.map((item) => ({ kind: "timed" as const, item })),
  ];
}

export type DayListProps = {
  list: MonthDayList;
  nowMs: number;
  /** Today in the tile: what's over drops off. */
  fromNow: boolean;
  onOpenEvent: (eventId: string) => void;
  /** Every row on two lines, nothing hidden (the expanded view). */
  whole?: boolean;
  /** The row the tile was clicked on (H26 a). */
  highlight?: string;
  /** Room for the rows, px (the tile); the expanded view takes them all. */
  room?: number;
};

/** A day's events: all-day first, then Today's rows; the richest that fit, else "N more". */
export function DayList({
  list,
  nowMs,
  fromNow,
  onOpenEvent,
  whole,
  highlight,
  room = 0,
}: DayListProps) {
  const heights = useRowHeights();
  const layout = useTileLayout();
  const rows = rowsOf(list, nowMs, fromNow);
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  let fit = whole
    ? { variant: two, shown: rows.length, more: 0 }
    : fitRows(rows.length, room, [two, one], { columns: 1 });
  if (fit.shown === 0 && !whole) fit = fitRows(rows.length, room, [one]);
  return (
    <>
      {rows
        .slice(0, fit.shown)
        .map((r) =>
          r.kind === "allDay" ? (
            <AllDayRow
              key={r.event.key}
              event={r.event}
              variant={fit.variant}
              onOpen={onOpenEvent}
              highlight={r.event.key === highlight}
            />
          ) : (
            <DayRow
              key={r.item.key}
              item={r.item}
              variant={fit.variant}
              nowMs={nowMs}
              onOpen={(i) => onOpenEvent(i.entityId)}
              dim={whole && dayItemOver(r.item, nowMs)}
              highlight={r.item.key === highlight}
              shortcut={false}
            />
          ),
        )}
      {whole ? null : <MoreLine count={fit.more} name={layout.title ? undefined : MONTH_NAME} />}
    </>
  );
}

/** A day's small-caps label, 28 px (the studio's `glab`). */
export function DayHeading({ label }: { label: string }) {
  return (
    <Eyebrow as="p" tone="muted" className="flex h-7 shrink-0 items-center">
      <Keep>{label}</Keep>
    </Eyebrow>
  );
}

/** Whether a day has nothing left to list (today's events all over). */
export function dayListEmpty(list: MonthDayList, nowMs: number, fromNow: boolean): boolean {
  return rowsOf(list, nowMs, fromNow).length === 0;
}

// ── The tile ────────────────────────────────────────────────────────────────

export type MonthViewProps = {
  month: MonthKey;
  weeks: readonly MonthDay[][];
  byDay: ReadonlyMap<string, MonthEvent[]>;
  todayKey: string;
  nowMs: number;
  steps: MonthSteps;
  /** A day's list, for the side-by-side layout. */
  listFor: (key: string) => MonthDayList;
  /** A click on a day (the tile: expand on it, ⌘-click opens Calendar there). */
  onDay: (day: MonthDay, e: MouseEvent) => void;
  /** The title: Calendar on this month. */
  onTitle: () => void;
  onOpenEvent: (eventId: string) => void;
  /** "Updated 10:31" when the calendar's last read failed. */
  stale?: ReactNode;
  /** Stories only: the day under the pointer. */
  hoverKey?: string;
};

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** Month's tile at 2×2: the month, and beside it a day's events when the tile is wide. */
export function MonthView(props: MonthViewProps) {
  const { weeks, byDay, todayKey, nowMs, stale } = props;
  const layout = useTileLayout();
  const [hovered, setHovered] = useState<string | null>(props.hoverKey ?? null);
  const room = {
    width: layout.inner.width,
    height: Math.max(0, layout.inner.height - (stale ? STALE_H : 0)),
  };
  const fit = monthLayout(room, weeks.length);
  // Beside the month: the day under the pointer, today by default.
  const sideKey = hovered ?? todayKey;
  const sideList = fit.side ? props.listFor(sideKey) : null;
  const fromNow = sideKey === todayKey;
  return (
    <Tile
      name={monthLabel(props.month)}
      right={<MonthArrows {...props.steps} />}
      onTitleClick={props.onTitle}
    >
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 gap-10">
          <MonthGrid
            weeks={weeks}
            byDay={byDay}
            width={fit.grid.width}
            height={fit.grid.height}
            titles={fit.titles}
            shortHeads={fit.shortHeads}
            hoverKey={props.hoverKey}
            onDay={props.onDay}
            onHover={fit.side ? setHovered : undefined}
          />
          {sideList ? (
            <TileList className="min-w-0">
              <DayHeading label={dayHeading(sideKey, todayKey, false)} />
              {dayListEmpty(sideList, nowMs, fromNow) ? (
                <p className="text-sm text-muted-foreground">
                  {fromNow ? "Nothing else today" : "Nothing on this day"}
                </p>
              ) : (
                <DayList
                  list={sideList}
                  nowMs={nowMs}
                  fromNow={fromNow}
                  onOpenEvent={props.onOpenEvent}
                  room={room.height - LABEL_H}
                />
              )}
            </TileList>
          ) : null}
        </div>
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

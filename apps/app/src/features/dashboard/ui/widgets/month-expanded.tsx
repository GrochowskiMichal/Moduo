// HW-52 — Month's expanded view (studio `expanded5`, H21 b): the month large
// on the left, the chosen day beside it. A tile's click on a day opens the box
// on that day; a click on one of its events opens it on that event's day with
// the row highlighted (H26 a). In the box a click on a day shows it beside the
// month; ⌘-click opens Calendar there. Back and forward sit in the header, by
// the month's name, and move the tile with it. "New event on <day>" opens
// Calendar on that day, where an event gets its time. The calendar's states
// are the tile's.

import { Plus } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { monthAnchorKey, type MonthEvent, monthLabel, monthOfKey } from "@/features/calendar/month";
import { cn } from "@/lib/utils";

import {
  ROW_FOCUS_RING,
  SourceGate,
  TileBoxProvider,
  TileList,
  useTileBox,
  wantsModule,
} from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { ExpandedHeaderExtra } from "../expanded-view";
import {
  DayHeading,
  dayHeading,
  DayList,
  dayListEmpty,
  MONTH_ERROR,
  MonthArrows,
  MonthGrid,
} from "./month-parts";
import { MonthNotConnected, openCalendarOn, openEvent, useMonthData } from "./month-widget";

/** The month's width in the box, as drawn (px). */
const GRID_W = 600;
/** Room under the month for the stale line, px. */
const STALE_H = 20;

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" });

/** The day the box opens on: the clicked day, the day of the clicked event,
 * else `fallback` (today in the shown month, or that month's 1st). */
export function openingDay(
  item: string | undefined,
  byDay: ReadonlyMap<string, MonthEvent[]>,
  fallback: string,
): string {
  if (!item) return fallback;
  if (monthOfKey(item)) return item;
  for (const [key, events] of byDay) if (events.some((e) => e.key === item)) return key;
  return fallback;
}

function NewEventRow({ dayKey }: { dayKey: string }) {
  const [y, m, d] = dayKey.split("-").map(Number);
  return (
    <button
      type="button"
      onClick={() => openCalendarOn(dayKey)}
      className={cn(
        "-mx-2 flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-state-hover hover:text-foreground",
        ROW_FOCUS_RING,
      )}
    >
      <Plus className="size-icon-sm" aria-hidden />
      <span>New event on {weekday.format(new Date(y, m - 1, d))}</span>
    </button>
  );
}

function MonthBox({
  data,
  item,
  canWrite,
  stale,
}: {
  data: ReturnType<typeof useMonthData>;
  item?: string;
  canWrite: boolean;
  stale: ReactNode;
}) {
  const box = useTileBox();
  const [selected, setSelected] = useState(() =>
    openingDay(item, data.byDay, monthAnchorKey(data.month, data.todayKey)),
  );
  const { setMonth } = data;
  // The box opens on the clicked day's month, once: the arrows move it after
  // that. Opened without a day (Enter, a blank spot) it keeps the shown month.
  const opened = useRef<string | null>(item ? selected : null);
  useEffect(() => {
    const m = opened.current ? monthOfKey(opened.current) : null;
    opened.current = null;
    if (m) setMonth(m);
  }, [setMonth]);
  const height = Math.max(0, box.height - (stale ? STALE_H : 0));
  const width = Math.min(GRID_W, Math.round(box.width * 0.6));
  const list = data.listFor(selected);
  const onDay = (day: { key: string }, e: MouseEvent) => {
    if (wantsModule(e)) openCalendarOn(day.key);
    else setSelected(day.key);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 gap-10">
        <MonthGrid
          weeks={data.weeks}
          byDay={data.byDay}
          width={width}
          height={height}
          titles={false}
          shortHeads
          selectedKey={selected}
          onDay={onDay}
        />
        <TileList className="min-w-0">
          <DayHeading label={dayHeading(selected, data.todayKey, true)} />
          {dayListEmpty(list, data.nowMs, false) ? (
            <p className="py-1.5 text-sm text-muted-foreground">Nothing on this day</p>
          ) : (
            <DayList
              list={list}
              nowMs={data.nowMs}
              fromNow={false}
              onOpenEvent={openEvent}
              whole
              highlight={item}
            />
          )}
          {canWrite ? <NewEventRow dayKey={selected} /> : null}
        </TileList>
      </div>
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </div>
  );
}

export function MonthExpanded({ widget, item, canWrite }: ExpandedSlotProps) {
  const data = useMonthData(widget.id);
  return (
    <TileBoxProvider titleHidden>
      {data.unconnected ? null : (
        <ExpandedHeaderExtra>
          <span className="text-sm font-medium whitespace-nowrap text-muted-foreground">
            {monthLabel(data.month)}
          </span>
          <MonthArrows {...data.steps} />
        </ExpandedHeaderExtra>
      )}
      <SourceGate
        source={data.source}
        isEmpty={false}
        empty={{ title: "Nothing this month" }}
        errorTitle={MONTH_ERROR}
        now={new Date(data.nowMs)}
      >
        {(stale) =>
          data.unconnected ? (
            <MonthNotConnected />
          ) : (
            <MonthBox data={data} item={item} canWrite={canWrite} stale={stale} />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

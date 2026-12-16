// HW-52 — W04 Month (specs/home-widgets.md AC1–AC5; studio-group5.js
// `monthW`): this month at 2×2, Monday first, your busy days marked with up to
// three dots (H82 a), titles in the days where they fit, a day's events beside
// it on wide tiles. Shaped by `features/calendar/month.ts`; drawn by
// `month-parts.tsx`.
//
// Clicks (H21 b, REPLAN §18): a day expands Month with that day beside it;
// ⌘-click on a day, or the title, opens Calendar there (`?day=`). Back and
// forward step a month at a time within the calendar's first read, shared by
// the tile and its box (`month-shown.ts`), never saved. It reads Calendar's
// events and calendars, your own as Today has them, and shows everything on
// any page (no scope).

import { type MouseEvent, useCallback, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { localDayKey } from "@/features/calendar/lens";
import {
  canStepMonth,
  dayList,
  monthAnchorKey,
  type MonthDay,
  monthEvents,
  type MonthInput,
  type MonthKey,
  monthLabel,
  monthWeeks,
  shiftMonth,
  weeksSpan,
} from "@/features/calendar/month";
import { useMinuteTick } from "@/features/calendar/ui/use-minute-tick";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { Keep, SourceGate, Tile, useRowClick, WidgetState } from "../../kit";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";
import { MONTH_ERROR, MONTH_NAME, MonthView, type MonthViewProps } from "./month-parts";
import { useShownMonth } from "./month-shown";
import { CAL_CONNECT } from "./today-widget";

/** Calendar on a day ("2026-12-16"): the title, ⌘-click on a day. */
export function openCalendarOn(dayKey: string): void {
  openModuleRoute("/calendar", { day: dayKey });
}

export const openEvent = (eventId: string) => openEntity("event", eventId);
const openCalendar = () => openModuleRoute("/calendar");

/** Month's data for one widget: the shown month, its weeks, your events, the arrows. */
export function useMonthData(widgetId: string) {
  const calendar = useDashboardSource("calendar");
  const shared = useDashboardSource("calendarShared");
  const { userId } = useAuth();
  const nowMs = useMinuteTick();
  const now = new Date(nowMs);
  // Today's key and this month move at midnight.
  const todayKey = localDayKey(now);
  const year = now.getFullYear();
  const monthIndex = now.getMonth();
  const current = useMemo<MonthKey>(() => ({ year, month: monthIndex }), [year, monthIndex]);
  const [month, setMonth] = useShownMonth(widgetId, current);
  const weeks = useMemo(() => monthWeeks(month, todayKey), [month, todayKey]);
  const input = useMemo<MonthInput>(
    () => ({
      events: calendar.data.events,
      accounts: calendar.data.accounts,
      self: userId,
      shared: shared.data,
    }),
    [calendar.data.events, calendar.data.accounts, userId, shared.data],
  );
  const { byDay, connected } = useMemo(() => {
    const span = weeksSpan(weeks);
    return monthEvents(input, span.from, span.to);
  }, [input, weeks]);
  const listFor = useCallback((key: string) => dayList(input, key), [input]);
  const steps = useMemo(
    () => ({
      canBack: canStepMonth(month, current, -1),
      canForward: canStepMonth(month, current, 1),
      onStep: (dir: 1 | -1) => setMonth(shiftMonth(month, dir)),
    }),
    [month, current, setMonth],
  );
  // Until teammates' calendars are known, their events could pass for yours.
  const source = useMemo(
    () => ({ ...calendar, loading: calendar.loading || shared.loading }),
    [calendar, shared.loading],
  );
  // No calendar of your own and no events at all: connect one.
  // A failed read (degraded) is no proof of no calendar.
  const unconnected = !connected && !calendar.data.degraded && calendar.data.events.length === 0;
  return {
    month,
    setMonth,
    weeks,
    byDay,
    todayKey,
    nowMs,
    steps,
    listFor,
    source,
    unconnected,
  };
}

/** No calendar yet: "Connect your calendar", under the word Month (no arrows). */
export function MonthNotConnected({ onConnect = openCalendar }: { onConnect?: () => void }) {
  return (
    <Tile name={MONTH_NAME}>
      <WidgetState
        kind="notConnected"
        title="Connect your calendar"
        illustration={CAL_CONNECT}
        action={
          <Button type="button" variant="secondary" size="sm" onClick={onConnect}>
            <Keep>Connect a calendar</Keep>
          </Button>
        }
      />
    </Tile>
  );
}

export type MonthBodyProps = MonthViewProps & {
  /** No calendar of your own and nothing on it. */
  unconnected: boolean;
  onConnect?: () => void;
};

/** Month's tile from shaped data: pure, for stories and tests. */
export function MonthBody({ unconnected, onConnect, ...view }: MonthBodyProps) {
  if (unconnected) return <MonthNotConnected onConnect={onConnect} />;
  return <MonthView {...view} />;
}

/** The Home tile: shaped data through the calendar source's states. */
export function MonthWidget({ widget }: WidgetComponentProps) {
  const d = useMonthData(widget.id);
  const rowClick = useRowClick();
  // A day: expand Month on it (H21 b); ⌘-click opens Calendar there.
  const onDay = useCallback(
    (day: MonthDay, e: MouseEvent) => rowClick(day.key, () => openCalendarOn(day.key))(e),
    [rowClick],
  );
  const onTitle = useCallback(
    () => openCalendarOn(monthAnchorKey(d.month, d.todayKey)),
    [d.month, d.todayKey],
  );
  return (
    <SourceGate
      source={d.source}
      tile={{ name: monthLabel(d.month), onTitleClick: onTitle }}
      // An empty month is still the month: there is no empty state.
      isEmpty={false}
      empty={{ title: "Nothing this month" }}
      errorTitle={MONTH_ERROR}
      now={new Date(d.nowMs)}
    >
      {(stale) => (
        <MonthBody
          unconnected={d.unconnected}
          month={d.month}
          weeks={d.weeks}
          byDay={d.byDay}
          todayKey={d.todayKey}
          nowMs={d.nowMs}
          steps={d.steps}
          listFor={d.listFor}
          onDay={onDay}
          onTitle={onTitle}
          onOpenEvent={openEvent}
          stale={stale}
        />
      )}
    </SourceGate>
  );
}

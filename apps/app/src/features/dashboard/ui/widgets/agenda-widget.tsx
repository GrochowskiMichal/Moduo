// HW-51 — Agenda (W03, specs/home-widgets.md AC1–AC5): the next seven days of
// your calendar, from now, by day. Shaped by Today's own day line over a week
// (`features/calendar/agenda.ts`), so its rows are Today's (`DayRow`): time,
// calendar bar, title, and Join while a call is on or within 15 minutes.
// Frames: the studio's `agendaW` (studio-group5.js).
//
//   List     2×2 and 4×4 under 860 px inside: the days under their labels
//            (Today, Tomorrow, Wed 16 Dec), two lines an event when every
//            event fits that way, else one line with "N more" (`fitGroups`);
//            two lines only under 300 px inside.
//   Split    from 860 px inside: the next meeting large on the left with its
//            countdown (a later day's name when today is done) and Join
//            (H56 a), the days beside it; from 1,700 px beside it, the days
//            in two columns, split whole.
//
// Today's past events drop off (the expanded view keeps them, dimmed);
// all-day events say All day and lead their day. It follows a page's scope
// (HW-6): the calendar and sessions arrive filtered, and the title row names
// the scope. Join is a one-step control that opens the link through
// `openExternalHttpUrl`; ⇧⌘J stays Today's.

import type { ReactNode } from "react";
import { useMemo } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import {
  type AgendaDay,
  agendaDays,
  agendaNext,
  shapeAgenda,
  withoutItem,
} from "@/features/calendar/agenda";
import { type DayItem, dayItemOver, type DayLineDay } from "@/features/calendar/today";

import {
  fitGroups,
  type GroupFit,
  Keep,
  MoreLine,
  type RowVariant,
  SourceGate,
  Tile,
  TileList,
  TWO_COLUMNS_MIN,
  useRowHeights,
  useTileLayout,
} from "../../kit";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";
import { DayRow, NextColumn, TodayEmpty, TodayNotConnected, useDayLineInput } from "./today-widget";
import { type UpcomingScope, UpcomingScopeLabel } from "./upcoming-parts";
import { useUpcomingScope } from "./upcoming-widget";

export const AGENDA_NAME = "Agenda";
/** The empty state: quiet, no full stop. */
export const AGENDA_EMPTY = "Nothing in the next 7 days";
export const AGENDA_ERROR = "Couldn't load your calendar";

/** Under this inner width a list keeps two-line rows (the studio's `g5fit`). */
const NARROW_ROWS = 300;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;
/** The gap between the two day columns (`gap-10`, the studio's 40 px). */
const COLUMN_GAP = 40;

const openItem = (item: DayItem) => openEntity(item.entityType, item.entityId);
const openCalendar = () => openModuleRoute("/calendar");

/** A day's small-caps label, 28 px (the studio's `glab`, `GROUP_LABEL_H`). */
function DayLabel({ label }: { label: string }) {
  return (
    <Eyebrow as="p" tone="muted" className="flex h-7 shrink-0 items-center">
      <Keep>{label}</Keep>
    </Eyebrow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

interface DaysProps {
  days: readonly AgendaDay[];
  fit: GroupFit;
  nowMs: number;
  onOpen: (item: DayItem) => void;
  /** The expanded view: what's over stays, dimmed. */
  dimOver?: boolean;
  /** The row the tile was clicked on (H26 a). */
  highlight?: string;
}

/** The fitted days: a label, then the rows that fit, each day as far as it got. */
export function AgendaDays({ days, fit, nowMs, onOpen, dimOver, highlight }: DaysProps) {
  return (
    <>
      {days.map((day, i) => {
        const n = fit.shown[i] ?? 0;
        if (n === 0) return null;
        return (
          <div key={day.key} className="flex shrink-0 flex-col">
            <DayLabel label={day.label} />
            {day.items.slice(0, n).map((item) => (
              <DayRow
                key={item.key}
                item={item}
                variant={fit.variant}
                nowMs={nowMs}
                onOpen={onOpen}
                shortcut={false}
                dim={dimOver && dayItemOver(item, nowMs)}
                highlight={highlight === item.key}
              />
            ))}
          </div>
        );
      })}
    </>
  );
}

/** Two lines an event when all fit, else one with "N more"; two only under 300 px. */
function useDayFit(days: readonly AgendaDay[], width: number, height: number): GroupFit {
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const sizes = days.map((d) => d.items.length);
  const fit = fitGroups(sizes, height, width < NARROW_ROWS ? [two] : [two, one]);
  // Not even one two-line row fits a narrow, short room: one-line rows instead.
  return fit.shown.some((n) => n > 0) ? fit : fitGroups(sizes, height, [one]);
}

interface ListProps {
  days: readonly AgendaDay[];
  width: number;
  height: number;
  nowMs: number;
  onOpen: (item: DayItem) => void;
}

/** One column of days: the whole list, or one of the wide tile's columns. */
function DayList({ days, width, height, nowMs, onOpen }: ListProps) {
  const layout = useTileLayout();
  const fit = useDayFit(days, width, height);
  return (
    <TileList>
      <AgendaDays days={days} fit={fit} nowMs={nowMs} onOpen={onOpen} />
      <MoreLine count={fit.more} name={layout.title ? undefined : AGENDA_NAME} />
    </TileList>
  );
}

/** Beside the next meeting: the days in one list, or two columns from 1,700 px. */
function SplitRight({ days, width, height, nowMs, onOpen }: ListProps) {
  if (width < TWO_COLUMNS_MIN) {
    return <DayList days={days} width={width} height={height} nowMs={nowMs} onOpen={onOpen} />;
  }
  const half = Math.ceil(days.length / 2);
  const columnWidth = Math.floor((width - COLUMN_GAP) / 2);
  const columns = [days.slice(0, half), days.slice(half)].filter((c) => c.length > 0);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-10">
      {columns.map((col) => (
        // Each column's width is geometry from the fit, not a design value.
        <div
          key={col[0]?.key}
          data-testid="agenda-column"
          className="flex min-h-0 shrink-0"
          style={{ width: columnWidth }}
        >
          <DayList days={col} width={columnWidth} height={height} nowMs={nowMs} onOpen={onOpen} />
        </div>
      ))}
    </div>
  );
}

function StateTile({
  right,
  stale,
  children,
}: {
  right?: ReactNode;
  stale?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Tile name={AGENDA_NAME} right={right}>
      <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
        <div className="min-h-0 flex-1">{children}</div>
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

export type AgendaBodyProps = {
  /** The week as shaped (`shapeAgenda`), what's over included. */
  lines: readonly DayLineDay[];
  /** You've connected a calendar of your own. */
  connected: boolean;
  nowMs: number;
  /** "Updated 10:31" when the calendar's last read failed. */
  stale?: ReactNode;
  /** On a scoped page: its name in the title row. */
  scope?: UpcomingScope | null;
  /** Open an item in its module (⌘-click, or a click in the expanded view). */
  onOpen?: (item: DayItem) => void;
  /** Connect a calendar. */
  onConnect?: () => void;
};

/** Agenda's tile, drawn from shaped data: pure, for stories and tests. */
export function AgendaBody({
  lines,
  connected,
  nowMs,
  stale,
  scope,
  onOpen = openItem,
  onConnect = openCalendar,
}: AgendaBodyProps) {
  const layout = useTileLayout();
  const right = scope ? <UpcomingScopeLabel scope={scope} /> : undefined;
  const days = agendaDays(lines, nowMs);
  if (!connected && lines.every((d) => d.items.length === 0)) {
    return (
      <StateTile right={right} stale={stale}>
        <TodayNotConnected detail="" onConnect={onConnect} />
      </StateTile>
    );
  }
  if (days.length === 0) {
    return (
      <StateTile right={right} stale={stale}>
        <TodayEmpty title={AGENDA_EMPTY} />
      </StateTile>
    );
  }
  const height = layout.inner.height - (stale ? STALE_H : 0);
  const first = days[0];
  const next = layout.split && first ? agendaNext(first, nowMs) : null;
  if (next && first) {
    const rest = withoutItem(days, next);
    // Today's next timed thing counts down; a later day (or an all-day event) is named.
    const label = first.today && !next.allDay ? undefined : first.label;
    return (
      <Tile name={AGENDA_NAME} right={right}>
        <NextColumn item={next} nowMs={nowMs} label={label} shortcut={false} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {rest.length > 0 ? (
            <SplitRight
              days={rest}
              width={layout.rightWidth}
              height={height}
              nowMs={nowMs}
              onOpen={onOpen}
            />
          ) : (
            <div className="min-h-0 flex-1" />
          )}
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  return (
    <Tile name={AGENDA_NAME} right={right}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DayList
          days={days}
          width={layout.inner.width}
          height={height}
          nowMs={nowMs}
          onOpen={onOpen}
        />
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

// ── Data ────────────────────────────────────────────────────────────────────

/** Agenda's week for the signed-in person, re-shaped when the data or the day changes. */
export function useAgenda() {
  const { input, nowMs, source } = useDayLineInput();
  const week = useMemo(() => shapeAgenda(input), [input]);
  return { week, nowMs, source };
}

/** The Home tile: shaped data through the calendar source's states. */
export function AgendaWidget(_props: WidgetComponentProps) {
  const { week, nowMs, source } = useAgenda();
  const scope = useUpcomingScope();
  return (
    <SourceGate
      source={source}
      tile={{ name: AGENDA_NAME, right: scope ? <UpcomingScopeLabel scope={scope} /> : undefined }}
      isEmpty={false}
      empty={{ title: AGENDA_EMPTY }}
      errorTitle={AGENDA_ERROR}
      now={new Date(nowMs)}
    >
      {(stale) => (
        <AgendaBody
          lines={week.days}
          connected={week.connected}
          nowMs={nowMs}
          stale={stale}
          scope={scope}
        />
      )}
    </SourceGate>
  );
}

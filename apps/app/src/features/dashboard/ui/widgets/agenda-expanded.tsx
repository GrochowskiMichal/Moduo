// HW-51 — Agenda's expanded view (studio `expanded5`): the week's days under
// their labels, every event as a two-line row, Join where it applies, the
// clicked row highlighted (H26 a). Today keeps what's over, dimmed: the tile
// starts from now and the box is where you look back (the studio's note on
// Agenda). A row opens its event or task in its module. The calendar's
// states are the tile's: loading, a first failure with Retry, "Updated" when
// stale, Connect when you have no calendar and nothing in the week.

import type { ReactNode } from "react";

import { agendaDays } from "@/features/calendar/agenda";
import type { DayItem } from "@/features/calendar/today";

import {
  type GroupFit,
  type RowVariant,
  SourceGate,
  TileBoxProvider,
  TileList,
  useRowHeights,
} from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";
import { AGENDA_EMPTY, AGENDA_ERROR, AgendaDays, useAgenda } from "./agenda-widget";
import { TodayEmpty, TodayNotConnected } from "./today-widget";

const openItem = (x: DayItem) => openEntity(x.entityType, x.entityId);

function Week({
  days,
  nowMs,
  item,
  stale,
}: {
  days: ReturnType<typeof agendaDays>;
  nowMs: number;
  item?: string;
  stale: ReactNode;
}) {
  const heights = useRowHeights();
  const two: RowVariant = { lines: 2, height: heights.two };
  const fit: GroupFit = { variant: two, shown: days.map((d) => d.items.length), more: 0 };
  return (
    <TileList>
      <AgendaDays days={days} fit={fit} nowMs={nowMs} onOpen={openItem} dimOver highlight={item} />
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </TileList>
  );
}

export function AgendaExpanded({ item }: ExpandedSlotProps) {
  const { week, nowMs, source } = useAgenda();
  const days = agendaDays(week.days, nowMs, { keepOver: true });
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: AGENDA_EMPTY }}
        errorTitle={AGENDA_ERROR}
        now={new Date(nowMs)}
      >
        {(stale) =>
          !week.connected && days.length === 0 ? (
            <TodayNotConnected detail="" />
          ) : days.length === 0 ? (
            <TodayEmpty title={AGENDA_EMPTY} />
          ) : (
            <Week days={days} nowMs={nowMs} item={item} stale={stale} />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

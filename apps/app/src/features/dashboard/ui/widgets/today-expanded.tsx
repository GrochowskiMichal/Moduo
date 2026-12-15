// HW-12 — Today's expanded view (H23 a): the whole day as two-line rows, what's
// over kept and dimmed, Join where it applies, the clicked row highlighted
// (H26 a). A row opens its event or task in its module. The calendar's states
// are the tile's: loading, a first failure with Retry, "Updated" when stale,
// and Connect when you have no calendar and nothing on today.

import type { ReactNode } from "react";

import { type DayItem, dayItemOver } from "@/features/calendar/today";

import { SourceGate, TileBoxProvider, TileList, useRowHeights } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";
import { DayRow, TodayEmpty, TodayNotConnected, useTodayLine } from "./today-widget";

const openItem = (x: DayItem) => openEntity(x.entityType, x.entityId);

function Day({
  items,
  nowMs,
  item,
  stale,
}: {
  items: DayItem[];
  nowMs: number;
  item?: string;
  stale: ReactNode;
}) {
  const rows = useRowHeights();
  return (
    <TileList>
      {items.map((i) => (
        <DayRow
          key={i.key}
          item={i}
          variant={{ lines: 2, height: rows.two }}
          nowMs={nowMs}
          onOpen={openItem}
          dim={dayItemOver(i, nowMs)}
          highlight={i.key === item}
        />
      ))}
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </TileList>
  );
}

export function TodayExpanded({ item }: ExpandedSlotProps) {
  const { line, nowMs, source } = useTodayLine();
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: "Nothing on today" }}
        errorTitle="Couldn't load your calendar"
        now={new Date(nowMs)}
      >
        {(stale) =>
          !line.connected && line.items.length === 0 ? (
            <TodayNotConnected />
          ) : line.items.length === 0 ? (
            <TodayEmpty title="Nothing on today" />
          ) : (
            <Day items={line.items} nowMs={nowMs} item={item} stale={stale} />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

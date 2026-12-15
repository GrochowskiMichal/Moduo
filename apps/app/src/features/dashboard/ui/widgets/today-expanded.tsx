// HW-12 — Today's expanded view (H23 a): the whole day as two-line rows, what's
// over kept and dimmed, Join where it applies, the clicked row highlighted
// (H26 a). A row opens its event or task in its module.

import { dayItemOver } from "@/features/calendar/today";

import { TileBoxProvider, TileList, useRowHeights, WidgetState } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";
import { DayRow, useTodayLine } from "./today-widget";

function Day({ item }: { item?: string }) {
  const { line, nowMs } = useTodayLine();
  const rows = useRowHeights();
  if (line.items.length === 0) {
    return <WidgetState kind="empty" title="Nothing on today" />;
  }
  return (
    <TileList>
      {line.items.map((i) => (
        <DayRow
          key={i.key}
          item={i}
          variant={{ lines: 2, height: rows.two }}
          nowMs={nowMs}
          onOpen={(x) => openEntity(x.entityType, x.entityId)}
          dim={dayItemOver(i, nowMs)}
          highlight={i.key === item}
        />
      ))}
    </TileList>
  );
}

export function TodayExpanded({ item }: ExpandedSlotProps) {
  return (
    <TileBoxProvider titleHidden>
      <Day item={item} />
    </TileBoxProvider>
  );
}

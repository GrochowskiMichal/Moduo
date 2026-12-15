// HW-14 — Deadlines' expanded view (H23 a): every deadline the tile reads, as
// two-line rows, late ones first, the clicked row highlighted (H26 a). A row
// opens its task in Tasks. The tasks' states are the tile's: loading, a first
// failure with Retry, "Updated" when stale, and the empty flag.

import type { ReactNode } from "react";

import type { Deadline } from "@/features/tasks/home";

import { SourceGate, TileBoxProvider, TileList, useRowHeights } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";
import { DeadlineRow, DeadlinesEmpty, needsWideWhen, useDeadlines } from "./deadlines-widget";

const openTask = (d: Deadline) => openEntity("task", d.taskId);

function All({
  deadlines,
  item,
  stale,
}: {
  deadlines: Deadline[];
  item?: string;
  stale: ReactNode;
}) {
  const rows = useRowHeights();
  const wideWhen = needsWideWhen(deadlines);
  return (
    <TileList>
      {deadlines.map((d) => (
        <DeadlineRow
          key={d.taskId}
          deadline={d}
          variant={{ lines: 2, height: rows.two }}
          onOpen={openTask}
          highlight={d.taskId === item}
          wideWhen={wideWhen}
        />
      ))}
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </TileList>
  );
}

export function DeadlinesExpanded({ item }: ExpandedSlotProps) {
  const { deadlines, source } = useDeadlines();
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: "Nothing due in the next month" }}
        errorTitle="Couldn't load your tasks"
      >
        {(stale) =>
          deadlines.length === 0 ? (
            <DeadlinesEmpty title="Nothing due in the next month" />
          ) : (
            <All deadlines={deadlines} item={item} stale={stale} />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

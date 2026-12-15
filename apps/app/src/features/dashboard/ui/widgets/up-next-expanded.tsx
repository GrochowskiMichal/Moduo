// HW-13 — Up next's expanded view (H23 a; the studio's `expanded1` for
// `upnext`): the rest of today from now on as two-line rows, Join where it
// applies, the clicked row highlighted (H26 a). With no meeting left, the
// next task with Start comes first; with nothing at all, "Nothing else
// today". The sources' states are the tile's: loading, a first failure with
// Retry, and "Updated" when stale.

import type { ReactNode } from "react";

import { type DayItem, dayItemOver } from "@/features/calendar/today";
import type { FocusRow } from "@/features/tasks/home";

import {
  SourceGate,
  TileBoxProvider,
  TileList,
  TileRow,
  TileRowControl,
  useRowClick,
  useRowHeights,
} from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";
import { DayRow } from "./today-widget";
import {
  StartButton,
  TaskMeta,
  UP_NEXT_EMPTY_TITLE,
  UpNextEmpty,
  useUpNext,
} from "./up-next-widget";

const openItem = (x: DayItem) => openEntity(x.entityType, x.entityId);

function StaleLine({ stale }: { stale: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** The next task: its title and date, Start beside it. */
function TaskRow({
  row,
  canWrite,
  onStart,
}: {
  row: FocusRow;
  canWrite: boolean;
  onStart: (row: FocusRow) => void;
}) {
  const rowClick = useRowClick();
  const rows = useRowHeights();
  return (
    <TileRow
      height={rows.two}
      label={row.task.title}
      onClick={rowClick(row.task.id, () => openEntity("task", row.task.id))}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-md leading-5 text-foreground">{row.task.title}</span>
        <TaskMeta row={row} />
      </span>
      {canWrite ? (
        <TileRowControl>
          <StartButton row={row} onStart={onStart} />
        </TileRowControl>
      ) : null}
    </TileRow>
  );
}

export function UpNextExpanded({ item, canWrite }: ExpandedSlotProps) {
  const { thing, line, nowMs, source, start } = useUpNext(canWrite);
  const rows = useRowHeights();
  const left = line.items.filter((i) => !dayItemOver(i, nowMs));
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: UP_NEXT_EMPTY_TITLE }}
        errorTitle="Couldn't load what's next"
        now={new Date(nowMs)}
      >
        {(stale) =>
          left.length > 0 || thing.kind === "task" ? (
            <TileList>
              {thing.kind === "task" ? (
                <TaskRow row={thing.row} canWrite={canWrite} onStart={start} />
              ) : null}
              {left.map((i) => (
                <DayRow
                  key={i.key}
                  item={i}
                  variant={{ lines: 2, height: rows.two }}
                  nowMs={nowMs}
                  onOpen={openItem}
                  highlight={i.key === item}
                  shortcut={false}
                />
              ))}
              <StaleLine stale={stale} />
            </TileList>
          ) : (
            <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
              <div className="min-h-0 flex-1">
                <UpNextEmpty />
              </div>
              <StaleLine stale={stale} />
            </div>
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

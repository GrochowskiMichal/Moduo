// HW-24 — Board's expanded view (H23 a; the studio's `expanded2` for board):
// everything waiting for you as two-line rows with Review or Reply on hover,
// then everyone at work, the clicked row highlighted (H26 a). A row opens its
// message or item. The source's states are the tile's: loading, a first
// failure with Retry, "Updated" when stale, and the empty drawing.

import type { ReactNode } from "react";

import type { BoardShape } from "@/features/anw/home/board";

import { SourceGate, TileBoxProvider, TileList, useRowHeights } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import {
  AtWorkLabel,
  BOARD_EMPTY,
  BOARD_ERROR,
  BoardAtRowView,
  BoardEmpty,
  BoardWaitRowView,
  useBoard,
  WaitingLabel,
} from "./board-widget";

function All({ shape, item, stale }: { shape: BoardShape; item?: string; stale: ReactNode }) {
  const heights = useRowHeights();
  return (
    <TileList>
      {shape.waiting.length > 0 ? (
        <>
          <WaitingLabel />
          {shape.waiting.map((row) => (
            <BoardWaitRowView
              key={row.key}
              row={row}
              variant={{ lines: 2, height: heights.two }}
              highlight={row.key === item}
            />
          ))}
        </>
      ) : null}
      {shape.atWork.length > 0 ? (
        <div className={shape.waiting.length > 0 ? "mt-4 flex flex-col" : "flex flex-col"}>
          <AtWorkLabel />
          {shape.atWork.map((row) => (
            <BoardAtRowView
              key={row.key}
              row={row}
              height={heights.one}
              highlight={row.key === item}
            />
          ))}
        </div>
      ) : null}
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </TileList>
  );
}

export function BoardExpanded({ item }: ExpandedSlotProps) {
  const { shape, source } = useBoard();
  const empty = shape.waiting.length === 0 && shape.atWork.length === 0;
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: BOARD_EMPTY }}
        errorTitle={BOARD_ERROR}
      >
        {(stale) => (empty ? <BoardEmpty /> : <All shape={shape} item={item} stale={stale} />)}
      </SourceGate>
    </TileBoxProvider>
  );
}

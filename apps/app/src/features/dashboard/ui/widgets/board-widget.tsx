// HW-24 — Board (W52, specs/home-widgets.md AC1–AC5, AC12): the agents in the
// workspace, drawn like people (H41 b): each with its face on the colour its
// person chose in Crew (specs/anw-crew.md M1, M2), never an AI colour or
// badge. Shaped by `features/anw/home/board.ts` (`shapeBoard`), which also says
// the words. Frames: the studio's `boardW` (studio-group2.js).
//
//   narrow   under 860 px inside (every 2×2 but the widest windows, a 4×2
//            up to 1440): "Waiting for you", then "At work" below when it
//            all fits; else the waiting rows with "N more" and who's at work
//            in one line ("Scout, Ledger and Atlas at work").
//   wide     from 860 px inside: what waits for you on the left, who's at
//            work on the right (the studio's 58 to 42, 40 px apart).
//
// A waiting row is what the agent asks, the agent and why it's yours, and its
// age; hover (or a key inside the row) swaps the age for Review or Reply,
// which opens its message. An at-work row folds in what the agent holds
// (H68 a). A row's click expands the tile on it (HW-3); ⌘-click opens it.
// Offered and shown only while agents are on (AC12, HW-5); the tile with
// agents off is `BoardOff` in `features/anw/lazy.tsx`.

import { type ReactNode, useEffect, useMemo, useState } from "react";

import { DiAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import {
  atWorkLine,
  type BoardAgent,
  type BoardAtRow,
  type BoardShape,
  type BoardWaitRow,
  shapeBoard,
} from "@/features/anw/home/board";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../../context/dashboard-data-context";
import {
  fitRows,
  Keep,
  MoreLine,
  ROW_FOCUS_RING,
  type RowVariant,
  SourceGate,
  SPLIT_GUTTER,
  Tile,
  TileList,
  TileRow,
  TileRowControl,
  useRowClick,
  useRowHeights,
  useTileActions,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity } from "../../widget-nav";

export const BOARD_NAME = "Board";
export const BOARD_EMPTY = "Nothing from agents right now";
export const BOARD_ERROR = "Couldn't load the Board";
const NOTHING_WAITING = "Nothing waiting for you";

/** A group's label ("Waiting for you"), px: the studio's `glab`. */
const LABEL_H = 28;
/** The pinned "Scout, Ledger and Atlas at work" line, px: a 28 px hit target (P3). */
const AT_LINE_H = 28;
/** The space above "At work" under the waiting rows, px. */
const GROUP_GAP = 12;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;
/** Under this inner width, waiting rows keep two lines (the studio's fitRows). */
const NARROW_ROWS = 300;
/** The wide tile's waiting side: the studio's 58 of the room between the gutter. */
const WAIT_SHARE = 0.58;

/** The studio's `boardNone`: a board with two columns and a small tick. */
const BOARD_NONE = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="14" y="12" width="60" height="44" rx="4" />
      <path d="M14 24h60M44 24v32M22 34h14M22 42h10M52 34h14" />
      <path d="M30 64h28" />
    </g>
    <circle
      className={cn(ILL_DETAIL, "fill-card")}
      cx="74"
      cy="54"
      r="10"
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <path
      className={ILL_DETAIL}
      d="m70 54 3 3 5-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </>
);

/** Opens a conversation, or one message in it (chat's `?c=&m=` deep link). */
export function openMessage(channelId: string, messageId?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(ENTITY_OPEN_EVENT, {
      detail: messageId
        ? { type: "chat_channel", id: channelId, messageId }
        : { type: "chat_channel", id: channelId },
    }),
  );
}

const openWait = (row: BoardWaitRow) => openMessage(row.channelId, row.messageId);

/** An at-work row opens the first item its agent holds, else the agents' channel. */
export function openAtWork(row: BoardAtRow): void {
  if (row.open?.kind === "item") openEntity(row.open.entityType, row.open.entityId);
  else if (row.open?.kind === "channel") openMessage(row.open.channelId);
}

/** The agent's face on its person-chosen colour (Crew), round like a person. */
function AgentFace({ agent }: { agent: BoardAgent }) {
  return <DiAvatar name={agent.name} personId={agent.personId} agent={agent.look} size="sm" />;
}

const LABEL_CLASS = "flex h-7 shrink-0 items-center";

/** The two groups' small-caps labels, 28 px (fixed chrome, so small caps). */
export function WaitingLabel() {
  return (
    <Eyebrow as="p" tone="muted" className={LABEL_CLASS}>
      Waiting for you
    </Eyebrow>
  );
}

export function AtWorkLabel() {
  return (
    <Eyebrow as="p" tone="muted" className={LABEL_CLASS}>
      At work
    </Eyebrow>
  );
}

type WaitRowProps = {
  row: BoardWaitRow;
  variant: RowVariant;
  /** Draw the hover state (a story, or the frame's hover picture). */
  hover?: boolean;
  /** The row the tile was clicked on (H26 a). */
  highlight?: boolean;
};

/** One thing waiting for you: what's asked, the agent and why, its age; Review or Reply on hover. */
export function BoardWaitRowView({ row, variant, hover, highlight }: WaitRowProps) {
  const rowClick = useRowClick();
  const hidesOnHover = hover ? "hidden" : "group-focus-within:hidden group-hover:hidden";
  const age = (
    <Keep className={cn("text-xs leading-5 text-muted-foreground tabular-nums", hidesOnHover)}>
      {row.age}
    </Keep>
  );
  return (
    <TileRow
      height={variant.height}
      label={`${row.what}, ${row.agent.name}, ${row.detail}, ${row.age}`}
      onClick={rowClick(row.key, () => openWait(row))}
      className={cn("group gap-3.5", highlight ? "bg-state-active" : hover && "bg-state-hover")}
    >
      {variant.lines === 1 ? (
        <>
          <AgentFace agent={row.agent} />
          <span className="min-w-0 flex-1 truncate text-base text-foreground">{row.what}</span>
          {age}
        </>
      ) : (
        <>
          <span className="flex h-10 shrink-0 items-start">
            <AgentFace agent={row.agent} />
          </span>
          <span className="grid min-w-0 flex-1">
            <span className="truncate text-base leading-5 text-foreground">{row.what}</span>
            <span className="flex h-5 min-w-0 items-center gap-1.5 overflow-hidden text-xs text-muted-foreground">
              <span className="shrink-0">{row.agent.name}</span>
              <span className="ml-1 min-w-0 truncate text-subtle-foreground">{row.detail}</span>
            </span>
          </span>
          <span className="flex h-10 shrink-0 items-start">{age}</span>
        </>
      )}
      <TileRowControl
        className={hover ? "flex" : "hidden group-focus-within:flex group-hover:flex"}
      >
        <Button
          size="sm"
          variant="secondary"
          className="text-xs"
          aria-label={`${row.action}: ${row.what}`}
          onClick={() => openWait(row)}
        >
          <Keep>{row.action}</Keep>
        </Button>
      </TileRowControl>
    </TileRow>
  );
}

/** One agent at work: its face and name, what it's on to the right. */
export function BoardAtRowView({
  row,
  height,
  highlight,
}: {
  row: BoardAtRow;
  height: number;
  highlight?: boolean;
}) {
  const rowClick = useRowClick();
  return (
    <TileRow
      height={height}
      label={`${row.agent.name}, ${row.doing}`}
      onClick={rowClick(row.key, () => openAtWork(row))}
      className={cn("gap-3.5", highlight && "bg-state-active")}
    >
      <AgentFace agent={row.agent} />
      <span className="min-w-0 flex-1 truncate text-base text-foreground">{row.agent.name}</span>
      <span className="max-w-3/5 min-w-0 truncate text-right text-xs text-muted-foreground">
        {row.doing}
      </span>
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** "Nothing waiting for you": a quiet line where the waiting rows go. */
function NothingWaiting() {
  return (
    <p className="mt-1 h-6 shrink-0 truncate text-sm text-subtle-foreground">{NOTHING_WAITING}</p>
  );
}

/** Who's at work, as many rows as fit, else whole rows and "N more". */
function AtWorkRows({
  rows,
  height,
  moreName,
}: {
  rows: readonly BoardAtRow[];
  height: number;
  moreName?: string;
}) {
  const heights = useRowHeights();
  const fit = fitRows(rows.length, height, [{ lines: 1, height: heights.one }]);
  return (
    <>
      {rows.slice(0, fit.shown).map((row) => (
        <BoardAtRowView key={row.key} row={row} height={heights.one} />
      ))}
      <MoreLine count={fit.more} name={moreName} />
    </>
  );
}

type ViewProps = {
  shape: BoardShape;
  stale?: ReactNode;
  /** Index of the waiting row drawn hovered (stories; the frame's hover picture). */
  hoverRow?: number;
};

/** The pinned line under the waiting rows: who's at work, one line; a click expands. */
function AtWorkLine({ line }: { line: { names: string; tail: string } }) {
  const { expand } = useTileActions();
  return (
    <div className="flex h-7 shrink-0 items-end text-xs">
      {/* The names give way; the count and "at work" are never cut (as MoreLine). */}
      <button
        type="button"
        onClick={() => expand()}
        className={cn(
          "flex min-w-0 rounded-sm text-left text-subtle-foreground hover:text-foreground",
          ROW_FOCUS_RING,
        )}
      >
        <span className="min-w-0 truncate">{line.names}</span>
        <Keep className="whitespace-pre">{line.tail}</Keep>
      </button>
    </div>
  );
}

/** Narrow: what waits for you, then who's at work below if it fits, else one line of names. */
function NarrowBoard({ shape, stale, hoverRow }: ViewProps) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const width = layout.inner.width;
  const room = layout.inner.height - (stale ? STALE_H : 0);
  const moreName = layout.title ? undefined : BOARD_NAME;
  const { waiting, atWork } = shape;
  const variants = width < NARROW_ROWS ? [two] : [two, one];

  // Nothing waits: say so, then everyone at work in the rest.
  if (waiting.length === 0) {
    const atRoom = room - LABEL_H - 28 - GROUP_GAP - LABEL_H;
    return (
      <TileList>
        <WaitingLabel />
        <NothingWaiting />
        <div className="mt-3 flex min-h-0 flex-1 flex-col">
          <AtWorkLabel />
          <AtWorkRows rows={atWork} height={atRoom} moreName={moreName} />
        </div>
        <StaleLine stale={stale} />
      </TileList>
    );
  }

  // Everything fits: the waiting rows, then At work with every agent.
  const atH = atWork.length > 0 ? LABEL_H + atWork.length * heights.one : 0;
  const fitAll = (gap: number) =>
    fitRows(waiting.length, room - LABEL_H - atH - gap, variants, { moreHeight: 0 });
  let gap = atWork.length > 0 ? GROUP_GAP : 0;
  let all = fitAll(gap);
  // Two-line rows win over the space above "At work", as the studio's frame has them.
  if (gap > 0 && all.variant.lines === 1 && fitAll(0).variant.lines === 2) {
    gap = 0;
    all = fitAll(0);
  }
  if (all.shown === waiting.length) {
    return (
      <TileList>
        <WaitingLabel />
        {waiting.map((row, i) => (
          <BoardWaitRowView key={row.key} row={row} variant={all.variant} hover={hoverRow === i} />
        ))}
        {atWork.length > 0 ? (
          <div className={cn("flex shrink-0 flex-col", gap > 0 && "mt-3")}>
            <AtWorkLabel />
            {atWork.map((row) => (
              <BoardAtRowView key={row.key} row={row} height={heights.one} />
            ))}
          </div>
        ) : null}
        <StaleLine stale={stale} />
      </TileList>
    );
  }

  // Else: as many waiting rows as fit with "N more", who's at work in one line.
  const line = atWorkLine(atWork.map((r) => r.agent.name));
  const fit = fitRows(waiting.length, room - LABEL_H - (line ? AT_LINE_H : 0), variants);
  return (
    <TileList>
      <WaitingLabel />
      {waiting.slice(0, fit.shown).map((row, i) => (
        <BoardWaitRowView key={row.key} row={row} variant={fit.variant} hover={hoverRow === i} />
      ))}
      <StaleLine stale={stale} />
      {/* "N more" and who's at work, pinned to the bottom edge together. */}
      <div className="mt-auto flex shrink-0 flex-col">
        <MoreLine count={fit.more} name={moreName} />
        {line ? <AtWorkLine line={line} /> : null}
      </div>
    </TileList>
  );
}

/** Wide: what waits for you on the left, who's at work on the right. */
function WideBoard({ shape, stale, hoverRow }: ViewProps) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const leftWidth = Math.round((layout.inner.width - SPLIT_GUTTER) * WAIT_SHARE);
  const rightWidth = layout.inner.width - SPLIT_GUTTER - leftWidth;
  const room = layout.inner.height - LABEL_H - (stale ? STALE_H : 0);
  const moreName = layout.title ? undefined : BOARD_NAME;
  const { waiting, atWork } = shape;
  const fit = fitRows(waiting.length, room, [two, one]);
  return (
    <>
      {/* The two sides' widths are geometry from the tile's size, not design values. */}
      <div className="flex min-h-0 shrink-0 flex-col" style={{ width: leftWidth }}>
        <WaitingLabel />
        {waiting.length === 0 ? <NothingWaiting /> : null}
        {waiting.slice(0, fit.shown).map((row, i) => (
          <BoardWaitRowView key={row.key} row={row} variant={fit.variant} hover={hoverRow === i} />
        ))}
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={moreName} />
      </div>
      <div className="flex min-h-0 shrink-0 flex-col" style={{ width: rightWidth }}>
        <AtWorkLabel />
        <AtWorkRows rows={atWork} height={room + (stale ? STALE_H : 0)} moreName={moreName} />
      </div>
    </>
  );
}

/** Nothing from agents: the board drawing, quiet words, no full stop. */
export function BoardEmpty() {
  return <WidgetState kind="empty" title={BOARD_EMPTY} illustration={BOARD_NONE} />;
}

export type BoardBodyProps = {
  /** The two lists, shaped (`shapeBoard`). */
  shape: BoardShape;
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  hoverRow?: number;
};

/** Board's tile, drawn from shaped lists: pure, for stories and tests. */
export function BoardBody({ shape, stale, hoverRow }: BoardBodyProps) {
  const layout = useTileLayout();
  if (shape.waiting.length === 0 && shape.atWork.length === 0) {
    return (
      <Tile name={BOARD_NAME}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <BoardEmpty />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  const props = { shape, stale, hoverRow };
  return (
    <Tile name={BOARD_NAME}>
      {layout.split ? <WideBoard {...props} /> : <NarrowBoard {...props} />}
    </Tile>
  );
}

// ── Data ─────────────────────────────────────────────────────────────────────

/** Now, a minute at a time (Waiting on's clock). */
function useMinuteMs(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** The Board read, shaped. */
export function useBoard() {
  const source = useDashboardSource("anwBoard");
  // Ages move a minute at a time while Home stays open.
  const nowMs = useMinuteMs();
  const shape = useMemo(() => shapeBoard(source.data, nowMs), [source.data, nowMs]);
  return { shape, source };
}

/** The Home tile: shaped data through the source's states. */
export function BoardWidget(_props: WidgetComponentProps) {
  const { shape, source } = useBoard();
  return (
    <SourceGate
      source={source}
      tile={{ name: BOARD_NAME }}
      isEmpty={false}
      empty={{ title: BOARD_EMPTY }}
      errorTitle={BOARD_ERROR}
    >
      {(stale) => <BoardBody shape={shape} stale={stale} />}
    </SourceGate>
  );
}

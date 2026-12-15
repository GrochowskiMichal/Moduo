// HW-16 — W53 Close the day's drawing (studio-group1.js `closeW`, its
// expanded view and H66 a), on the kit. Pure view: the items come from
// `closeDayItems` (features/dashboard/close-day.ts) and every action from
// the caller, so the stories draw it with fixture items.
//
//   2×1, 2×2   what's still open, oldest first: two lines per item while every
//              item fits that way, else one; under 300 px inside, two lines
//              only (the studio's rule) and no per-row step. The bottom line
//              keeps "N more" and the button: "Roll the rest to tomorrow"
//              where it fits (300 px inside), else "Close the day" (H66 a).
//   clear      nothing left open: the drawing, quiet words and Close the day.
//   closed     "Day closed at 18:12" and nothing else (H57 a's reasoning).
//
// A row: the module's icon, the title, then when and what it is; its one step
// (Tomorrow, Reply, Add notes) on the right where there's room.

import { Calendar, Check, Mail, MessageCircle, Moon, Undo2 } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { CLOSE_DAY_STEP, type CloseDayItem, type CloseDayKind } from "../../close-day";
import { fitRows, MORE_LINE_H, type RowVariant } from "../../kit/fit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { ONE_STEP } from "../../kit/keys";
import { Keep, MoreLine, Tile, TileList, TileRow, TileRowControl } from "../../kit/tile";
import { useRowClick } from "../../kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";

export const CLOSE_DAY_NAME = "Close the day";
export const CLOSE_DAY_CLEAR = "Nothing left open";
export const CLOSE_DAY_ERROR = "Couldn't load what's still open";
/** The button where it fits (H66 a): it says what it does. */
export const ROLL_LABEL = "Roll the rest to tomorrow";

/** From this width inside: the long button label and each row's one step. */
const ROOM_FOR_STEPS = 300;
/** The studio keeps 36 px under the rows for the button line. */
const FOOT_ROOM = MORE_LINE_H + 4;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;

/** "Day closed at 18:12". */
export function closedWords(time: string): string {
  return `Day closed at ${time}`;
}

/** What Close the day's buttons and rows do; the widget wires them to the stores. */
export interface CloseDayActions {
  /** A row's one step: Tomorrow (a task), Reply (mail, chat), Add notes (a meeting). */
  step: (item: CloseDayItem) => void;
  /** Open the item in its module (⌘-click, or a click in the expanded view). */
  open: (item: CloseDayItem) => void;
  /** The button: roll every task still open to tomorrow and close the day. */
  roll: () => void;
  /** Nothing left open: close the day. */
  close: () => void;
}

export interface CloseDayViewProps {
  items: readonly CloseDayItem[];
  actions: CloseDayActions;
  /** When today was closed (a clock time), or null while it's open. */
  closedAt: string | null;
  /** false on a "view" member of Tasks: no Tomorrow, and the button only closes. */
  canWrite: boolean;
  /** Add notes needs Notes you can write in. */
  canAddNotes: boolean;
  /** A step or the roll is on its way: its button waits. */
  busy?: boolean;
  /** The "Updated 10:31" line when a source is stale. */
  stale?: ReactNode;
  /** Stories only: draw this row's hover (the studio's hover frame). */
  hoverRow?: number;
}

/** The studio's `dayClosed`: a sun under the horizon, and a moon. */
export const DAY_CLOSED_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 56h76M22 64h52" />
      <path d="M28 56a20 20 0 0 1 40 0" />
    </g>
    <path
      className={ILL_DETAIL}
      d="M66 14a9 9 0 0 0 12 12 12 12 0 1 1-12-12Z"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinejoin="round"
    />
  </>
);

const KIND_ICON: Record<CloseDayKind, typeof Check> = {
  task: Check,
  mail: Mail,
  chat: MessageCircle,
  meeting: Calendar,
};

/** Whether a row's one step shows: Tomorrow writes Tasks, Add notes writes Notes. */
function hasStep(item: CloseDayItem, canWrite: boolean, canAddNotes: boolean): boolean {
  if (item.kind === "task") return canWrite;
  if (item.kind === "meeting") return canAddNotes;
  return true;
}

interface RowProps {
  item: CloseDayItem;
  variant: RowVariant;
  /** The one step on the right (300 px and wider). */
  step: boolean;
  actions: CloseDayActions;
  busy?: boolean;
  hover: boolean;
  /** The expanded view's highlighted row (H26 a). */
  highlight?: boolean;
}

/** One open thing: its module's icon, the title, when and what; its step on the right. */
export function CloseDayRow({ item, variant, step, actions, busy, hover, highlight }: RowProps) {
  const rowClick = useRowClick();
  const Icon = KIND_ICON[item.kind];
  const label = `${item.title}, ${item.first}, ${item.detail}`;
  return (
    <TileRow
      height={variant.height}
      onClick={rowClick(item.key, () => actions.open(item))}
      label={label}
      className={cn("gap-3.5", (hover || highlight) && "bg-state-hover")}
    >
      <span
        aria-hidden="true"
        className="grid size-4 shrink-0 place-items-center text-subtle-foreground"
      >
        <Icon className="size-icon-sm" />
      </span>
      {variant.lines === 1 ? (
        <span className="min-w-0 flex-1 truncate text-base text-foreground">{item.title}</span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-base leading-5 text-foreground">{item.title}</span>
          <span className="flex h-5 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Keep className="tabular-nums">{item.first}</Keep>
            <span className="min-w-0 truncate text-subtle-foreground">{item.detail}</span>
          </span>
        </span>
      )}
      {step ? (
        <TileRowControl>
          <Button
            variant="secondary"
            size="sm"
            className="text-xs"
            disabled={busy}
            onClick={() => actions.step(item)}
            aria-label={`${CLOSE_DAY_STEP[item.kind]}: ${item.title}`}
          >
            <Keep>{CLOSE_DAY_STEP[item.kind]}</Keep>
          </Button>
        </TileRowControl>
      ) : null}
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** The button: rolls the rest to tomorrow (where it says so), or only closes. */
function RollButton({
  long,
  rolls,
  busy,
  actions,
}: {
  long: boolean;
  /** It moves tasks (you can write and some are open): it says so where it fits. */
  rolls: boolean;
  busy?: boolean;
  actions: CloseDayActions;
}) {
  return (
    <Button size="sm" disabled={busy} onClick={() => actions.roll()} {...ONE_STEP}>
      {rolls ? <Undo2 aria-hidden="true" /> : <Moon aria-hidden="true" />}
      <Keep>{long && rolls ? ROLL_LABEL : CLOSE_DAY_NAME}</Keep>
    </Button>
  );
}

/** Whether the button moves anything: a task row you can write. */
const rollsTasks = (items: readonly CloseDayItem[], canWrite: boolean) =>
  canWrite && items.some((i) => i.kind === "task");

/** The rows that fit and the bottom line with "N more" and the button. */
function OpenList({
  items,
  actions,
  canWrite,
  canAddNotes,
  busy,
  stale,
  hoverRow,
  width,
  height,
}: Omit<CloseDayViewProps, "closedAt"> & { width: number; height: number }) {
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const wide = width >= ROOM_FOR_STEPS;
  // Under 300 px a row keeps its second line: the title alone says too little.
  const variants = wide ? [two, one] : [two];
  const room = height - FOOT_ROOM - (stale ? STALE_H : 0);
  let fit = fitRows(items.length, room, variants, { moreHeight: 0 });
  if (fit.shown === 0 && fit.more === 0 && items.length > 0) {
    fit = fitRows(items.length, room, [one], { moreHeight: 0 });
  }
  const shown = fit.shown;
  const more = items.length - shown;
  return (
    <TileList>
      {items.slice(0, shown).map((item, index) => (
        <CloseDayRow
          key={item.key}
          item={item}
          variant={fit.variant}
          step={wide && hasStep(item, canWrite, canAddNotes)}
          actions={actions}
          busy={busy}
          hover={hoverRow === index}
        />
      ))}
      <StaleLine stale={stale} />
      <MoreLine count={more}>
        <RollButton long={wide} rolls={rollsTasks(items, canWrite)} busy={busy} actions={actions} />
      </MoreLine>
    </TileList>
  );
}

/** Nothing left open: the drawing, quiet words, and Close the day. */
export function CloseDayClear({
  actions,
  busy,
  stale,
}: {
  actions: CloseDayActions;
  busy?: boolean;
  stale?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
      <div className="min-h-0 flex-1">
        <WidgetState kind="empty" title={CLOSE_DAY_CLEAR} illustration={DAY_CLOSED_DRAWING} />
      </div>
      <StaleLine stale={stale} />
      <MoreLine count={0}>
        <Button size="sm" disabled={busy} onClick={() => actions.close()} {...ONE_STEP}>
          <Moon aria-hidden="true" />
          <Keep>{CLOSE_DAY_NAME}</Keep>
        </Button>
      </MoreLine>
    </div>
  );
}

/** The day is closed: when, and nothing else. */
export function CloseDayClosed({ at }: { at: string }) {
  return <WidgetState kind="empty" title={closedWords(at)} illustration={DAY_CLOSED_DRAWING} />;
}

/** Close the day's tile body at its size. */
export function CloseDayView(props: CloseDayViewProps) {
  const layout = useTileLayout();
  let body: ReactNode;
  if (props.closedAt !== null) body = <CloseDayClosed at={props.closedAt} />;
  else if (props.items.length === 0) {
    body = <CloseDayClear actions={props.actions} busy={props.busy} stale={props.stale} />;
  } else {
    body = <OpenList {...props} width={layout.inner.width} height={layout.inner.height} />;
  }
  return <Tile name={CLOSE_DAY_NAME}>{body}</Tile>;
}

/**
 * The expanded view: every open thing as a two-line row with its step, the
 * clicked row highlighted (H26 a), and the button under them.
 */
export function CloseDayExpandedView({
  items,
  actions,
  closedAt,
  canWrite,
  canAddNotes,
  busy,
  stale,
  item,
}: Omit<CloseDayViewProps, "hoverRow"> & { item?: string }) {
  const heights = useRowHeights();
  const two: RowVariant = { lines: 2, height: heights.two };
  if (closedAt !== null) return <CloseDayClosed at={closedAt} />;
  if (items.length === 0) return <CloseDayClear actions={actions} busy={busy} stale={stale} />;
  return (
    <TileList>
      {items.map((row) => (
        <CloseDayRow
          key={row.key}
          item={row}
          variant={two}
          step={hasStep(row, canWrite, canAddNotes)}
          actions={actions}
          busy={busy}
          hover={false}
          highlight={row.key === item}
        />
      ))}
      <StaleLine stale={stale} />
      <div className="mt-4 flex shrink-0">
        <RollButton long rolls={rollsTasks(items, canWrite)} busy={busy} actions={actions} />
      </div>
    </TileList>
  );
}

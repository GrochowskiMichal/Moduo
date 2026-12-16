// HW-10 — W09 Focus's drawing (studio-group1.js `focusW`), on the kit: the
// layout per size, the rows, the wide split and the states. Pure view: the
// rows come from `focusRows` (features/tasks/home.ts) and every action from
// the caller, so the stories draw it with fixture rows.

import { Check, Play, Plus, X } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { normalizeLabelColor } from "@/components/tag-colors";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import type { FocusRow } from "@/features/tasks/home";
import { cn } from "@/lib/utils";

import type { WidgetSize } from "../../engine/types";
import { fitRows, type RowVariant } from "../../kit/fit";
import { ROW_FOCUS_RING } from "../../kit/focus-ring";
import { Keep, MoreLine, Tile, TileList, TileRow, TileRowControl } from "../../kit/tile";
import { useRowClick } from "../../kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../kit/tile-box";

export const FOCUS_NAME = "Focus";

/** What Focus's rows do; the widget wires them to the store and the Focus run. */
export interface FocusActions {
  /** Check a task off (with Undo); `index` is its row, where it stays (H27 a). */
  check: (row: FocusRow, index: number) => void;
  /** Untick a task checked here: the check-off's Undo. */
  untick: (row: FocusRow) => void;
  /** Start the shared Focus run on it. */
  start: (row: FocusRow) => void;
  /** Hover's "Focus on this": start on it and move it to the top of the queue. */
  focusOnThis: (row: FocusRow) => void;
  /** Hover's Remove: take it out of the queue (the task stays). */
  remove: (row: FocusRow) => void;
  /** Open the task in Tasks. */
  open: (row: FocusRow) => void;
}

export interface FocusViewProps {
  rows: readonly FocusRow[];
  actions: FocusActions;
  /** false on a "view" member: no check, Start or hover actions; rows still open. */
  canWrite: boolean;
  size: WidgetSize;
  /** The "Updated 10:31" line when the source is stale. */
  stale?: ReactNode;
  /** Stories only: draw this row's hover actions (the studio's hover frame). */
  hoverRow?: number;
}

const TITLE = "text-md text-foreground";
const DONE = "line-through decoration-subtle-foreground opacity-50";

export function ProjectDot({ color }: { color: string | null }) {
  return color ? (
    <span
      aria-hidden="true"
      data-label={normalizeLabelColor(color)}
      className="tag-dot size-1.5 shrink-0 rounded-full"
    />
  ) : (
    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-subtle-foreground" />
  );
}

/** The date that matters, with "late" in words when it has passed. */
export function When({ row, className }: { row: FocusRow; className?: string }) {
  if (!row.when) return null;
  return (
    <Keep className={cn("tabular-nums", className)}>
      {row.late ? `${row.when} late` : row.when}
    </Keep>
  );
}

/** The ring: a one-step check (or untick) for a writer, a plain mark otherwise. */
function CheckRing({
  row,
  index,
  canWrite,
  actions,
  ring = "size-4",
}: {
  row: FocusRow;
  index: number;
  canWrite: boolean;
  actions: FocusActions;
  ring?: string;
}) {
  const mark = (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full border-2",
        row.done ? "border-foreground bg-foreground text-card" : "border-muted-foreground",
        ring,
      )}
    >
      {row.done ? <Check className="size-icon-xs" strokeWidth={3.5} /> : null}
    </span>
  );
  if (!canWrite) return <span className="flex shrink-0">{mark}</span>;
  return (
    <TileRowControl>
      <button
        type="button"
        aria-label={row.done ? `Reopen ${row.task.title}` : `Complete ${row.task.title}`}
        aria-pressed={row.done}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          if (row.done) actions.untick(row);
          else actions.check(row, index);
        }}
        className={cn("inline-flex rounded-full", ROW_FOCUS_RING)}
      >
        {mark}
      </button>
    </TileRowControl>
  );
}

/**
 * Hover's one-step controls' names: Focus's "Focus on this" and Remove, or a
 * widget's own (Upcoming's Start and Unschedule, HW-50). `remove: null`
 * leaves the second out for that row.
 */
export interface HoverLabels {
  focus: string;
  remove: string | null;
}

const FOCUS_HOVER: HoverLabels = { focus: "Focus on this", remove: "Remove from your queue" };

/** Hover's two one-step controls: "Focus on this" and Remove. */
function HoverActions({
  row,
  actions,
  forced,
  labels = FOCUS_HOVER,
}: {
  row: FocusRow;
  actions: FocusActions;
  forced: boolean;
  labels?: HoverLabels;
}) {
  return (
    <TileRowControl
      className={cn("gap-0.5", forced ? "flex" : "hidden group-focus-within:flex group-hover:flex")}
    >
      <IconButton icon={Play} label={labels.focus} onClick={() => actions.focusOnThis(row)} />
      {labels.remove ? (
        <IconButton icon={X} label={labels.remove} onClick={() => actions.remove(row)} />
      ) : null}
    </TileRowControl>
  );
}

interface RowProps {
  row: FocusRow;
  index: number;
  height: number;
  showProject: boolean;
  canWrite: boolean;
  actions: FocusActions;
  hover: boolean;
  /** Off: no "Focus on this" or Remove on hover (a View's rows, HW-15). */
  hoverActions?: boolean;
  /** The expanded view's highlighted row (H26 a). */
  highlight?: boolean;
  /** No project at all, in either variant (Upcoming on its project's page, HW-50). */
  hideProject?: boolean;
  /** The "when" in the warning text colour (Upcoming's Earlier, HW-50). */
  lateTone?: boolean;
  /** Hover's controls' names, when they aren't Focus's. */
  hoverLabels?: HoverLabels;
  /** One-line rows keep the "when" column when a row has none, so projects line up (Upcoming). */
  whenSlot?: boolean;
}

function useOpen(row: FocusRow, actions: FocusActions) {
  const rowClick = useRowClick();
  return rowClick(row.task.id, () => actions.open(row));
}

function OneLineRow({
  row,
  index,
  height,
  showProject,
  canWrite,
  actions,
  hover,
  hoverActions = true,
  highlight,
  hideProject,
  lateTone,
  hoverLabels,
  whenSlot,
}: RowProps) {
  const open = useOpen(row, actions);
  const acts = canWrite && !row.done && hoverActions;
  const hideOnHover = acts && (hover ? "hidden" : "group-focus-within:hidden group-hover:hidden");
  return (
    <TileRow
      height={height}
      onClick={open}
      label={row.task.title}
      className={cn("group", highlight && "ring-2 ring-ring")}
    >
      <CheckRing row={row} index={index} canWrite={canWrite} actions={actions} />
      <span className={cn("min-w-0 flex-1 truncate", TITLE, row.done && DONE)}>
        {row.task.title}
      </span>
      {showProject && !hideProject ? (
        <span
          className={cn(
            "flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground",
            row.done && "opacity-50",
          )}
        >
          <ProjectDot color={row.projectColor} />
          {row.project}
        </span>
      ) : null}
      {row.when ? (
        <span
          className={cn(
            "min-w-10 shrink-0 text-right text-xs",
            lateTone ? "text-warning-text" : "text-muted-foreground",
            hideOnHover,
            row.done && "opacity-50",
          )}
        >
          <When row={row} />
        </span>
      ) : whenSlot ? (
        <span aria-hidden="true" className={cn("min-w-10 shrink-0", hideOnHover)} />
      ) : null}
      {acts ? (
        <HoverActions row={row} actions={actions} forced={hover} labels={hoverLabels} />
      ) : null}
    </TileRow>
  );
}

function TwoLineRow({
  row,
  index,
  height,
  canWrite,
  actions,
  hover,
  hoverActions = true,
  highlight,
  hideProject,
  lateTone,
  hoverLabels,
}: RowProps) {
  const open = useOpen(row, actions);
  return (
    <TileRow
      height={height}
      onClick={open}
      label={row.task.title}
      className={cn("group", highlight && "ring-2 ring-ring")}
    >
      <CheckRing row={row} index={index} canWrite={canWrite} actions={actions} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate leading-5", TITLE, row.done && DONE)}>{row.task.title}</span>
        <span
          className={cn(
            "flex min-w-0 items-center gap-1.5 overflow-hidden text-xs leading-5 text-muted-foreground",
            row.done && "opacity-50",
          )}
        >
          <When row={row} className={lateTone ? "text-warning-text" : undefined} />
          {hideProject ? null : (
            <>
              <ProjectDot color={row.projectColor} />
              <span className="truncate">{row.project}</span>
            </>
          )}
          {row.estimate ? <Keep className="text-subtle-foreground">{row.estimate}</Keep> : null}
        </span>
      </span>
      {canWrite && !row.done && hoverActions ? (
        <HoverActions row={row} actions={actions} forced={hover} labels={hoverLabels} />
      ) : null}
    </TileRow>
  );
}

export function FocusTaskRow({
  variant,
  ...rest
}: Omit<RowProps, "height"> & { variant: RowVariant }) {
  return variant.lines === 1 ? (
    <OneLineRow {...rest} height={variant.height} />
  ) : (
    <TwoLineRow {...rest} height={variant.height} />
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

function StartButton({ row, actions }: { row: FocusRow; actions: FocusActions }) {
  return (
    <Button size="sm" onClick={() => actions.start(row)}>
      <Play />
      <Keep>Start</Keep>
    </Button>
  );
}

/** The first task still open, and where it is. */
function nextOf(rows: readonly FocusRow[]): { next: FocusRow; index: number } | null {
  const index = rows.findIndex((r) => !r.done);
  const next = rows[index];
  return next ? { next, index } : null;
}

/** 1×1, roomy: the next task with Start. */
function SmallWide({ rows, actions, canWrite, stale }: FocusViewProps) {
  const found = nextOf(rows);
  if (!found) return null;
  const { next, index } = found;
  return (
    <Tile name={FOCUS_NAME}>
      <span className="inline-flex items-center gap-1.5">
        <CheckRing row={next} index={index} canWrite={canWrite} actions={actions} ring="size-3.5" />
        <Eyebrow>Next</Eyebrow>
      </span>
      <p className="mt-2 line-clamp-3 text-2xl text-foreground">{next.task.title}</p>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <When row={next} />
        <ProjectDot color={next.projectColor} />
        <span className="truncate">{next.project}</span>
      </p>
      {canWrite ? (
        <div className="mt-auto flex items-end gap-2 pt-2">
          <StartButton row={next} actions={actions} />
        </div>
      ) : null}
      <StaleLine stale={stale} />
    </Tile>
  );
}

const CLAMP = ["line-clamp-1", "line-clamp-2", "line-clamp-3"] as const;

/** 1×1, small: the next task's title as far as it fits. */
function SmallNarrow({ rows, actions, canWrite, stale }: FocusViewProps) {
  const layout = useTileLayout();
  const found = nextOf(rows);
  if (!found) return null;
  const { next, index } = found;
  const staleH = stale ? 20 : 0;
  // leading-5: 20 px a line.
  const lines = Math.max(1, Math.min(3, Math.floor((layout.inner.height - 48 - staleH) / 20)));
  return (
    <Tile name={FOCUS_NAME}>
      <span className="mb-2 flex">
        <CheckRing row={next} index={index} canWrite={canWrite} actions={actions} ring="size-5" />
      </span>
      <p className={cn("text-base leading-5 text-foreground", CLAMP[lines - 1])}>
        {next.task.title}
      </p>
      <p className="mt-auto flex items-center gap-1.5 text-xs leading-5 text-muted-foreground">
        <When row={next} />
        <ProjectDot color={next.projectColor} />
      </p>
      <StaleLine stale={stale} />
    </Tile>
  );
}

/** Wide: the next task large on the left with Start (H56 a), the rest beside it. */
function Split(props: FocusViewProps) {
  const { rows, actions, canWrite, stale, hoverRow } = props;
  const layout = useTileLayout();
  const heights = useRowHeights();
  const found = nextOf(rows);
  if (!found) return <List {...props} />;
  const { next } = found;
  const rest = rows.map((row, index) => ({ row, index })).filter((r) => r.row !== next);
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const variants = layout.rightWidth >= 560 ? [one] : [two, one];
  const fit = fitRows(rest.length, layout.inner.height - (stale ? 20 : 0), variants, {
    columns: layout.columns,
  });
  const open = rows.filter((r) => !r.done).length;
  return (
    <Tile name={FOCUS_NAME}>
      {/* The column's width is geometry from the fit, not a design value. */}
      <div className="flex min-h-0 shrink-0 flex-col" style={{ width: layout.leftWidth }}>
        <Eyebrow>Next</Eyebrow>
        <p className="mt-2 line-clamp-3 text-2xl text-foreground">{next.task.title}</p>
        <p className="mt-2 flex min-w-0 items-center gap-1.5 overflow-hidden text-xs text-muted-foreground">
          <ProjectDot color={next.projectColor} />
          <span className="truncate">{next.project}</span>
          {next.when ? <When row={next} className="text-subtle-foreground" /> : null}
          {next.estimate ? <Keep className="text-subtle-foreground">{next.estimate}</Keep> : null}
        </p>
        {canWrite ? (
          <div className="mt-4 flex gap-2">
            <StartButton row={next} actions={actions} />
          </div>
        ) : null}
        <p className="mt-auto text-xs text-subtle-foreground tabular-nums">
          <Keep>{`${open} in your queue`}</Keep>
        </p>
      </div>
      <TileList>
        <div
          className={cn(
            "grid content-start gap-x-10",
            layout.columns === 2 ? "grid-cols-2" : "grid-cols-1",
          )}
        >
          {rest.slice(0, fit.shown).map(({ row, index }) => (
            <FocusTaskRow
              key={row.task.id}
              row={row}
              index={index}
              variant={fit.variant}
              showProject
              canWrite={canWrite}
              actions={actions}
              hover={hoverRow === index}
            />
          ))}
        </div>
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={layout.title ? undefined : FOCUS_NAME} />
      </TileList>
    </Tile>
  );
}

/**
 * A list: two lines per task when every task fits that way, else one (the
 * studio's `fitRows`); under 300 px inside, two lines only. One-line rows
 * show the project from 420 px.
 */
function List(props: FocusViewProps) {
  const { rows, actions, canWrite, stale, hoverRow } = props;
  const layout = useTileLayout();
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const wide = layout.inner.width >= 420;
  const variants = layout.inner.width < 300 ? [two] : [two, one];
  const room = layout.inner.height - (stale ? 20 : 0);
  let fit = fitRows(rows.length, room, variants);
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0) fit = fitRows(rows.length, room, [one]);
  if (fit.shown === 0) return <SmallNarrow {...props} />;
  return (
    <Tile name={FOCUS_NAME}>
      <TileList>
        {rows.slice(0, fit.shown).map((row, index) => (
          <FocusTaskRow
            key={row.task.id}
            row={row}
            index={index}
            variant={fit.variant}
            showProject={wide}
            canWrite={canWrite}
            actions={actions}
            hover={hoverRow === index}
          />
        ))}
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={layout.title ? undefined : FOCUS_NAME} />
      </TileList>
    </Tile>
  );
}

/** Focus's tile body at its size: 1×1 is the next task only; wide tiles split. */
export function FocusView(props: FocusViewProps) {
  const layout = useTileLayout();
  if (props.size === "1x1") {
    return layout.inner.width >= 240 ? <SmallWide {...props} /> : <SmallNarrow {...props} />;
  }
  return layout.split ? <Split {...props} /> : <List {...props} />;
}

/** Whether the tile has nothing to draw: no row, or (1×1) none still open. */
export function focusIsEmpty(rows: readonly FocusRow[], size: WidgetSize): boolean {
  return size === "1x1" ? !rows.some((r) => !r.done) : rows.length === 0;
}

/** The empty state's words: "All done" on a tile under 200 px wide (the studio's), once measured. */
export function focusEmptyTitle(tileWidth: number): string {
  return tileWidth > 0 && tileWidth < 200 ? "All done" : "Your queue is empty";
}

/**
 * The expanded view (studio `expanded1`): every task in the queue as a
 * two-line row, checked ones struck through in place, and a line to add one.
 */
export function FocusExpandedView({
  rows,
  actions,
  canWrite,
  item,
  onAdd,
}: {
  rows: readonly FocusRow[];
  actions: FocusActions;
  canWrite: boolean;
  item?: string;
  onAdd?: (title: string) => Promise<boolean>;
}) {
  const heights = useRowHeights();
  const two: RowVariant = { lines: 2, height: heights.two };
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!item) return;
    list.current
      ?.querySelector(`[data-focus-row="${CSS.escape(item)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [item]);
  return (
    <div ref={list} className="flex flex-col">
      {rows.map((row, index) => (
        <div key={row.task.id} data-focus-row={row.task.id} className="flex flex-col">
          <FocusTaskRow
            row={row}
            index={index}
            variant={two}
            showProject
            canWrite={canWrite}
            actions={actions}
            hover={false}
            highlight={item === row.task.id}
          />
        </div>
      ))}
      {canWrite && onAdd ? <AddLine onAdd={onAdd} /> : null}
    </div>
  );
}

/** "Add a task to your queue": a title, Enter, and it's at the end of the queue. */
function AddLine({ onAdd }: { onAdd: (title: string) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    const ok = await onAdd(t);
    setBusy(false);
    if (ok) setTitle("");
  };
  return (
    <label className="-mx-2 flex h-9 items-center gap-2.5 rounded-md px-2 text-subtle-foreground focus-within:text-foreground focus-within:ring-2 focus-within:ring-ring">
      <Plus className="size-icon-sm shrink-0" aria-hidden />
      <input
        value={title}
        readOnly={busy}
        aria-busy={busy}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder="Add a task to your queue"
        aria-label="Add a task to your queue"
        className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-subtle-foreground"
      />
    </label>
  );
}

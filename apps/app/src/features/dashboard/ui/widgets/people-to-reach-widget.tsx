// HW-22 — People to reach (W21, specs/home-widgets.md AC1–AC5): Needs
// attention and Reconnect in one list (H11). Shaped by
// `features/contacts/reach.ts` (`peopleToReach`), which also says the words.
// Frames: the studio's `reachW` (studio-group2.js).
//
//   2×1, 2×2   a list: two lines per person while every one fits that way
//              (under 300 px inside, two lines only), else one line with
//              the reason on the right; from 560 px wide a one-line row shows
//              the company between. A row is the person, the reason first,
//              then the company. "N more" when they don't fit.
//   wide       from 860 px inside (a 2×2 in the widest windows), the first
//              person large on the left with Write (H56 a), the rest beside.
//
// Hover (or a key inside the row) swaps the row's right side for Write, a new
// mail to them, and Later, which hides them for a week (saved in the
// widget's config). A reason is never red: an icon and words (P2). A row
// opens the contact; a click on the tile expands it (HW-3).

import { CalendarClock, Clock, PenLine, UserMinus } from "lucide-react";
import { type ReactNode, useLayoutEffect, useMemo } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import {
  bringBack,
  peopleToReach,
  putOffLater,
  type ReachReason,
  type ReachRow,
  readLater,
} from "@/features/contacts/reach";
import { barPrefill, requestBarCompose } from "@/features/email/compose/bar-compose";
import { useToday } from "@/features/tasks/use-today";
import { isTauriRuntime } from "@/lib/runtime";
import { undoToast } from "@/lib/undo-toast";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { WidgetInstance } from "../../engine/types";
import {
  fitRows,
  Keep,
  MoreLine,
  type RowVariant,
  SourceGate,
  Tile,
  TileList,
  TileRow,
  TileRowControl,
  useRowClick,
  useRowHeights,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";

export const REACH_NAME = "People to reach";
export const REACH_EMPTY = "You're in touch with everyone";
export const REACH_ERROR = "Couldn't load your contacts";

/** Under this inner width, a list keeps two-line rows (the studio's `fitRows`). */
const NARROW_ROWS = 300;
/** From this row width, a one-line row shows the company between (the studio's 560). */
const WIDE_ROW = 560;
/** Under this row width, a two-line row's reason gives way to Write and Later on hover. */
const TIGHT_ROW = 400;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;

const REASON_ICON: Record<ReachReason, typeof Clock> = {
  "follow-up": CalendarClock,
  "lead-quiet": UserMinus,
  quiet: Clock,
};

/** The studio's `peopleNone`: two people and a small tick. */
const PEOPLE_NONE = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="34" cy="26" r="10" />
      <path d="M14 62a20 20 0 0 1 40 0" />
      <circle cx="62" cy="30" r="8" />
      <path d="M58 46a16 16 0 0 1 20 16" />
    </g>
    <circle
      className={cn(ILL_DETAIL, "fill-card")}
      cx="76"
      cy="18"
      r="9"
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <path
      className={ILL_DETAIL}
      d="m72 18 3 3 5-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </>
);

/** What a row's two one-step controls do; absent (a view member, a story) draws none. */
export type ReachActions = {
  write: (row: ReachRow) => void;
  later: (row: ReachRow) => void;
};

const openContact = (row: ReachRow) => openEntity("contact", row.contactId);

/** The reason, its icon first; never cut (a number in it). */
function Why({ row, className }: { row: ReachRow; className?: string }) {
  const Icon = REASON_ICON[row.reason];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.25", className)}>
      <Icon aria-hidden className="size-3 shrink-0 text-subtle-foreground" />
      <Keep>{row.why}</Keep>
    </span>
  );
}

/** Hover's Write and Later, on the row's right. */
function RowActions({
  row,
  actions,
  forced,
}: {
  row: ReachRow;
  actions: ReachActions;
  forced: boolean;
}) {
  return (
    <TileRowControl
      className={cn("gap-1.5", forced ? "flex" : "hidden group-focus-within:flex group-hover:flex")}
    >
      {row.email ? (
        <Button
          size="sm"
          variant="secondary"
          className="text-xs"
          aria-label={`Write to ${row.name}`}
          onClick={() => actions.write(row)}
        >
          <Keep>Write</Keep>
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="secondary"
        className="text-xs"
        aria-label={`Later: hide ${row.name} for a week`}
        onClick={() => actions.later(row)}
      >
        <Keep>Later</Keep>
      </Button>
    </TileRowControl>
  );
}

type RowProps = {
  row: ReachRow;
  variant: RowVariant;
  /** A one-line row from 560 px: the company between the name and the reason. */
  wide: boolean;
  /** Under 400 px wide: a two-line row's reason gives way to Write and Later on hover. */
  tight?: boolean;
  actions?: ReachActions;
  /** Draw the hover state (a story, or the frame's hover picture). */
  hover?: boolean;
  /** The row the tile was clicked on (H26 a). */
  highlight?: boolean;
  onOpen: (row: ReachRow) => void;
};

/** One person: the name, the reason first, then the company. */
export function ReachPersonRow({
  row,
  variant,
  wide,
  tight = false,
  actions,
  hover,
  highlight,
  onOpen,
}: RowProps) {
  const rowClick = useRowClick();
  const hidesOnHover = actions
    ? hover
      ? "hidden"
      : "group-focus-within:hidden group-hover:hidden"
    : undefined;
  const label = [row.name, row.why, row.company].filter(Boolean).join(", ");
  return (
    <TileRow
      height={variant.height}
      label={label}
      onClick={rowClick(row.contactId, () => onOpen(row))}
      className={cn("group gap-3.5", highlight ? "bg-state-active" : hover && "bg-state-hover")}
    >
      {variant.lines === 1 ? (
        <>
          <PersonAvatar name={row.name} id={row.contactId} size="sm" />
          <span className="min-w-0 flex-1 truncate text-base text-foreground">{row.name}</span>
          {wide && row.company ? (
            <span className="max-w-1/3 min-w-0 truncate text-xs text-muted-foreground">
              {row.company}
            </span>
          ) : null}
          <Why row={row} className={cn("text-xs text-muted-foreground", hidesOnHover)} />
        </>
      ) : (
        <>
          <span className="flex h-10 shrink-0 items-start">
            <PersonAvatar name={row.name} id={row.contactId} size="sm" />
          </span>
          <span className="grid min-w-0 flex-1">
            <span className="truncate text-base leading-5 text-foreground">{row.name}</span>
            <span className="flex h-5 min-w-0 items-center gap-1.5 overflow-hidden text-xs text-muted-foreground">
              {/* In a narrow row, Write and Later need the reason's room while they show. */}
              <Why row={row} className={tight ? hidesOnHover : undefined} />
              {row.company ? (
                <span className="ml-1 min-w-0 truncate text-subtle-foreground">{row.company}</span>
              ) : null}
            </span>
          </span>
        </>
      )}
      {actions ? <RowActions row={row} actions={actions} forced={!!hover} /> : null}
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

type ViewProps = {
  rows: readonly ReachRow[];
  stale?: ReactNode;
  actions?: ReachActions;
  /** Index of the row drawn hovered (stories; the frame's hover picture). */
  hoverRow?: number;
  onOpen: (row: ReachRow) => void;
};

/** Rows from the top: the richest that fit everyone, else whole rows and "N more". */
function Rows({
  rows,
  stale,
  actions,
  hoverRow,
  onOpen,
  width,
  height,
  hoverOffset = 0,
  oneLine = false,
}: ViewProps & { width: number; height: number; hoverOffset?: number; oneLine?: boolean }) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const room = height - (stale ? STALE_H : 0);
  // Narrow rows keep two lines (the studio's fitRows); the split's wide right side reads on one.
  const variants = oneLine ? [one] : width < NARROW_ROWS ? [two] : [two, one];
  let fit = fitRows(rows.length, room, variants);
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0 && rows.length > 0) fit = fitRows(rows.length, room, [one]);
  const shown = rows.slice(0, Math.max(fit.shown, Math.min(1, rows.length)));
  return (
    <TileList>
      {shown.map((row, i) => (
        <ReachPersonRow
          key={row.contactId}
          row={row}
          variant={fit.variant}
          wide={width >= WIDE_ROW}
          tight={width < TIGHT_ROW}
          actions={actions}
          hover={hoverRow === i + hoverOffset}
          onOpen={onOpen}
        />
      ))}
      <StaleLine stale={stale} />
      <MoreLine count={fit.more} name={layout.title ? undefined : REACH_NAME} />
    </TileList>
  );
}

/** Wide: the first person large on the left with Write (H56 a), the rest beside. */
function SplitView({ rows, stale, actions, hoverRow, onOpen }: ViewProps) {
  const layout = useTileLayout();
  const [first, ...rest] = rows;
  if (!first) return null;
  return (
    <Tile name={REACH_NAME}>
      {/* The column's width is geometry from the tile's layout, not a design value. */}
      <div className="flex min-h-0 shrink-0 flex-col" style={{ width: layout.leftWidth }}>
        <Eyebrow>
          <Why row={first} />
        </Eyebrow>
        <div className="mt-3 flex min-w-0 items-center gap-3">
          <PersonAvatar name={first.name} id={first.contactId} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-xl text-foreground">{first.name}</p>
            {first.company ? (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{first.company}</p>
            ) : null}
          </div>
        </div>
        {first.about ? (
          <p className="mt-3 truncate text-xs text-muted-foreground">{first.about}</p>
        ) : null}
        {actions && first.email ? (
          <div className="mt-4 flex gap-2">
            <Button size="sm" onClick={() => actions.write(first)}>
              <PenLine />
              <Keep>Write</Keep>
            </Button>
          </div>
        ) : null}
      </div>
      <div
        className="flex min-h-0 shrink-0 flex-col"
        // The rows' width is geometry from the tile's layout.
        style={{ width: layout.rightWidth }}
      >
        <Rows
          rows={rest}
          stale={stale}
          actions={actions}
          hoverRow={hoverRow}
          hoverOffset={1}
          onOpen={onOpen}
          width={layout.rightWidth}
          height={layout.inner.height}
          oneLine={layout.rightWidth >= WIDE_ROW}
        />
      </div>
    </Tile>
  );
}

/** Nobody to reach: two people and a tick, quiet words, no full stop. */
export function ReachEmpty() {
  return <WidgetState kind="empty" title={REACH_EMPTY} illustration={PEOPLE_NONE} />;
}

export type PeopleToReachBodyProps = {
  /** The people, shaped (`peopleToReach`). */
  rows: readonly ReachRow[];
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  /** Write and Later; absent on a view-only Contacts (or a story). */
  actions?: ReachActions;
  hoverRow?: number;
  /** Open a person (⌘-click, or a click in the expanded view). */
  onOpen?: (row: ReachRow) => void;
};

/** People to reach's tile, drawn from shaped rows: pure, for stories and tests. */
export function PeopleToReachBody({
  rows,
  stale,
  actions,
  hoverRow,
  onOpen = openContact,
}: PeopleToReachBodyProps) {
  const layout = useTileLayout();
  if (rows.length === 0) {
    return (
      <Tile name={REACH_NAME}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <ReachEmpty />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  const props = { rows, stale, actions, hoverRow, onOpen };
  if (layout.split) return <SplitView {...props} />;
  return (
    <Tile name={REACH_NAME}>
      <Rows {...props} width={layout.inner.width} height={layout.inner.height} />
    </Tile>
  );
}

// ── Data and actions ────────────────────────────────────────────────────────

/** A new mail to them: Mail's composer on the Mac, the system's mail app on the web. */
export function writeTo(row: ReachRow): void {
  if (!row.email) return;
  if (isTauriRuntime()) {
    requestBarCompose(barPrefill({ to: [row.email], cc: [], subject: "" }), null);
    openModuleRoute("/email");
    return;
  }
  window.location.href = `mailto:${encodeURIComponent(row.email)}`;
}

/** The people for this tile, shaped with its Later list and today. */
export function usePeopleToReach(widget: WidgetInstance) {
  const source = useDashboardSource("peopleToReach");
  const today = useToday();
  const later = useMemo(() => readLater(widget.config), [widget.config]);
  const rows = useMemo(
    () => peopleToReach({ ...source.data, today, now: new Date(), later }),
    [source.data, today, later],
  );
  return { rows, source, today };
}

/** Each tile's config as last drawn (tile id → config), for Later and its Undo. */
const LATEST_CONFIG = new Map<string, Record<string, unknown>>();

/** Write and Later for a tile (or its box); null when it can't write. */
export function useReachActions(
  widget: WidgetInstance,
  canWrite: boolean,
  updateConfig: (patch: Record<string, unknown>) => void,
  today: string,
): ReachActions | undefined {
  // Later and Undo read the tile's config as it is when they run, from
  // whichever view drew it last (the box may have closed since the toast).
  useLayoutEffect(() => {
    LATEST_CONFIG.set(widget.id, widget.config);
  }, [widget.id, widget.config]);
  const id = widget.id;
  return useMemo(() => {
    if (!canWrite) return undefined;
    const current = () => readLater(LATEST_CONFIG.get(id) ?? {});
    return {
      write: writeTo,
      later: (row) => {
        updateConfig({ later: putOffLater(current(), row.contactId, today) });
        undoToast(`${row.name} comes back in a week`, {
          onUndo: () => updateConfig({ later: bringBack(current(), row.contactId) }),
        });
      },
    };
  }, [canWrite, updateConfig, today, id]);
}

/** The Home tile: shaped data through the source's states. */
export function PeopleToReachWidget({ widget, canWrite, updateConfig }: WidgetComponentProps) {
  const { rows, source, today } = usePeopleToReach(widget);
  const actions = useReachActions(widget, canWrite, updateConfig, today);
  return (
    <SourceGate
      source={source}
      tile={{ name: REACH_NAME }}
      isEmpty={false}
      empty={{ title: REACH_EMPTY }}
      errorTitle={REACH_ERROR}
    >
      {(stale) => <PeopleToReachBody rows={rows} stale={stale} actions={actions} />}
    </SourceGate>
  );
}

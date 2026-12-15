// HW-36 — W33 Recent notes' drawing (studio-group3.js `rnotesW`, `expanded3`),
// on the kit: the rows, "N more", the states. Pure view: the rows come from
// `shapeRecentNotes` (features/notes/home.ts) and every action from the
// caller, so the stories draw it with fixture rows.
//
//   2×1, 2×2   one list, last touched first, fitted by height: two lines a
//              note (the title, then its first line) when every note fits that
//              way, else one line (the title, its first line beside it); under
//              300 px inside, two lines only. Never a split, at any width
//              (the frame's). "N more" expands.
//
// A row: Notes' note icon, the title (a globe after it when published), the
// first line in the quiet grey, and when it was touched on the right.

import { FileText, Globe } from "lucide-react";
import type { ReactNode } from "react";

import type { HomeNote } from "@/features/notes/home";
import { cn } from "@/lib/utils";

import { fitRows, type RowVariant } from "../../kit/fit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { Keep, MoreLine, Tile, TileList, TileRow } from "../../kit/tile";
import { useRowClick } from "../../kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";

export const RECENT_NOTES_NAME = "Recent notes";
/** The empty state, quiet, no full stop, no shortcut (the brief's trap). */
export const RECENT_NOTES_EMPTY = "No notes yet";
/** A first failed read. */
export const RECENT_NOTES_ERROR = "Couldn't load your notes";

/** Under this inner width, two-line rows only (the studio's `fitRows`). */
const NARROW_ROWS = 300;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;

/** The studio's `notesNone`: a page with a folded corner and its lines. */
export const NOTES_NONE_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M24 8h34l14 14v42a2 2 0 0 1-2 2H24a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z" />
      <path d="M58 8v14h14M32 34h28M32 42h20" />
    </g>
    <path
      className={ILL_DETAIL}
      d="M32 50h12"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
    />
  </>
);

/** No notes: the page drawing, quiet words. */
export function RecentNotesEmpty() {
  return <WidgetState kind="empty" title={RECENT_NOTES_EMPTY} illustration={NOTES_NONE_DRAWING} />;
}

/** Notes' note icon, in the quiet grey. */
function NoteIcon() {
  return (
    <span
      aria-hidden="true"
      className="grid size-4 shrink-0 place-items-center text-subtle-foreground"
    >
      <FileText className="size-icon-sm" />
    </span>
  );
}

/** A published note's globe, after its title. */
function Published() {
  return (
    <span
      role="img"
      aria-label="Published"
      className="grid size-4 shrink-0 place-items-center text-subtle-foreground"
    >
      <Globe aria-hidden="true" className="size-icon-xs" />
    </span>
  );
}

interface RowProps {
  note: HomeNote;
  lines: 1 | 2;
  height: number;
  /** Draw the hover (a story, the frame's hover picture). */
  hover?: boolean;
  /** The expanded view's highlighted row (H26 a). */
  highlight?: boolean;
  onOpen: (note: HomeNote) => void;
}

/** One note: its icon, its title (and globe), its first line, when it was touched. */
export function RecentNoteRowView({ note, lines, height, hover, highlight, onOpen }: RowProps) {
  const rowClick = useRowClick();
  const label = [note.title, note.published ? "published" : "", note.touched]
    .filter(Boolean)
    .join(", ");
  const touched = (
    <span className="ml-auto min-w-10 shrink-0 text-right text-xs leading-5 text-muted-foreground tabular-nums">
      <Keep>{note.touched}</Keep>
    </span>
  );
  return (
    <TileRow
      height={height}
      onClick={rowClick(note.id, () => onOpen(note))}
      label={label}
      className={cn("gap-3.5", highlight ? "bg-state-active" : hover && "bg-state-hover")}
    >
      {lines === 1 ? (
        <>
          <NoteIcon />
          <span
            className={cn(
              "min-w-0 truncate text-base text-foreground",
              // The title leaves the first line room beside it (the frame's 45%).
              note.firstLine && "max-w-9/20",
            )}
          >
            {note.title}
          </span>
          {note.published ? <Published /> : null}
          {note.firstLine ? (
            <span className="min-w-0 flex-1 truncate text-base text-subtle-foreground">
              {note.firstLine}
            </span>
          ) : null}
          {touched}
        </>
      ) : (
        <>
          <span className="flex h-10 shrink-0 flex-col">
            <span className="flex h-5 items-center">
              <NoteIcon />
            </span>
          </span>
          <span className="grid min-w-0 flex-1 text-base leading-5">
            <span className="flex min-w-0 items-center gap-1">
              <span className="min-w-0 truncate text-foreground">{note.title}</span>
              {note.published ? <Published /> : null}
            </span>
            <span className="h-5 min-w-0 truncate text-subtle-foreground">{note.firstLine}</span>
          </span>
          <span className="flex h-10 shrink-0 items-start">{touched}</span>
        </>
      )}
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

export interface RecentNotesViewProps {
  notes: readonly HomeNote[];
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  /** Stories only: draw this row's hover (the studio's hover frame). */
  hoverRow?: number;
  /** Open a note in Notes (⌘-click, or a click in the expanded view). */
  onOpen: (note: HomeNote) => void;
}

/** Recent notes' tile body at its size. */
export function RecentNotesView({ notes, stale, hoverRow, onOpen }: RecentNotesViewProps) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  if (notes.length === 0) {
    return (
      <Tile name={RECENT_NOTES_NAME}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <RecentNotesEmpty />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const room = layout.inner.height - (stale ? STALE_H : 0);
  const variants = layout.inner.width < NARROW_ROWS ? [two] : [two, one];
  let fit = fitRows(notes.length, room, variants);
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0) fit = fitRows(notes.length, room, [one]);
  const shown = notes.slice(0, Math.max(fit.shown, 1));
  const lines = fit.variant.lines === 1 ? 1 : 2;
  return (
    <Tile name={RECENT_NOTES_NAME}>
      <TileList>
        {shown.map((note, i) => (
          <RecentNoteRowView
            key={note.id}
            note={note}
            lines={lines}
            height={fit.variant.height}
            hover={hoverRow === i}
            onOpen={onOpen}
          />
        ))}
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={layout.title ? undefined : RECENT_NOTES_NAME} />
      </TileList>
    </Tile>
  );
}

/**
 * The expanded view (studio `expanded3`): every note as a two-line row, last
 * touched first, the clicked one highlighted (H26 a).
 */
export function RecentNotesExpandedView({
  notes,
  stale,
  onOpen,
  item,
}: Omit<RecentNotesViewProps, "hoverRow"> & { item?: string }) {
  const heights = useRowHeights();
  if (notes.length === 0) return <RecentNotesEmpty />;
  return (
    <TileList>
      {notes.map((note) => (
        <RecentNoteRowView
          key={note.id}
          note={note}
          lines={2}
          height={heights.two}
          highlight={note.id === item}
          onOpen={onOpen}
        />
      ))}
      <StaleLine stale={stale} />
    </TileList>
  );
}

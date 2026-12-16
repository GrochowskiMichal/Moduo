/**
 * HW-53 — the Pinned note widget's pure shaper (specs/home-widgets.md W32,
 * studio-group5.js `pinnedW`, `pnFlow`): one note's content as Home's blocks,
 * and how they fill a tile that never scrolls (H4 b).
 *
 * The blocks come from the note's own document (`editor/pinned-doc.ts` walks
 * it the way the editor shows it); nothing here reads HTML or markdown, so a
 * tile only ever draws text. A block it doesn't know (a table, an embed, a
 * page row) is kept as its plain text, drawn quiet.
 *
 * The flow is the studio's: whole blocks fill columns top to bottom, a
 * heading never ends a column, the last paragraph is cut at a whole line (two
 * lines at least) and "Continues in the note" closes the tile when anything
 * is left. Wide tiles set the note in columns no wider than 720 px, 40 apart.
 * Heights are measured in the DOM with the real font (the widget's job) and
 * passed in, so the flow stays pure.
 */

import { displayTitle } from "./title";

/** A run of text; `href` when it's a link (opened only through `openExternalHttpUrl`). */
export interface PinnedSpan {
  text: string;
  href?: string;
}

/** One block of a pinned note, in the order the note shows it. */
export type PinnedBlock =
  | { kind: "p"; spans: PinnedSpan[] }
  | { kind: "h"; spans: PinnedSpan[] }
  /** A bullet (`marker` null) or numbered ("3.") list item. */
  | { kind: "li"; depth: number; marker: string | null; spans: PinnedSpan[] }
  /** A checklist item: `index` counts every checklist item in the note, in order. */
  | { kind: "check"; depth: number; index: number; checked: boolean; spans: PinnedSpan[] }
  /** A task line (a live task): its last known state, ticked in Tasks or the note. */
  | { kind: "task"; depth: number; done: boolean; spans: PinnedSpan[] }
  | { kind: "quote"; spans: PinnedSpan[] }
  | { kind: "code"; text: string }
  /** Anything else (a table, an embed, a page row): its plain text, quiet. */
  | { kind: "other"; text: string };

export type PinnedBlockKind = PinnedBlock["kind"];

/** A pinned note as the tile draws it. */
export interface PinnedNote {
  id: string;
  /** The note's title, or "Untitled". */
  title: string;
  /** The page it sits in (the title row's right); null at the top. */
  folder: string | null;
  /** Archived notes can't be edited: the rings are read only. */
  archived: boolean;
  /** The body: every block after the title line. */
  blocks: PinnedBlock[];
}

/**
 * One pinned note's read: the note, gone (deleted, or no longer yours to see),
 * or an error of its own (one note this client can't read never errors the others).
 */
export type PinnedNoteRead =
  { state: "ok"; note: PinnedNote } | { state: "gone" } | { state: "error" };

/** What the Pinned note source reads: each placed note by id. */
export interface PinnedNotesRead {
  notes: Readonly<Record<string, PinnedNoteRead>>;
  /** The ids this read was for: a newer pick waits for its own read. */
  covered: readonly string[];
}

export const NO_PINNED_NOTES: PinnedNotesRead = { notes: {}, covered: [] };

/** The tile's config key for its note, and the label the picker last saw. */
export const PINNED_NOTE_KEY = "noteId";
export const PINNED_LABEL_KEY = "noteLabel";

/** The tile's note id, or null when it isn't set up. */
export function pinnedNoteId(config: Record<string, unknown>): string | null {
  const id = config[PINNED_NOTE_KEY];
  return typeof id === "string" && id ? id : null;
}

/** The picked note's name as the picker saw it (the settings line). */
export function pinnedNoteLabel(config: Record<string, unknown>): string | null {
  const label = config[PINNED_LABEL_KEY];
  return typeof label === "string" && label.trim() ? label.trim() : null;
}

/** Where the title, ⌘-click and "Open in Notes" go: the note itself; null when unset. */
export function pinnedNoteLink(
  config: Record<string, unknown>,
): { route: string; search: Record<string, string>; module: string } | null {
  const id = pinnedNoteId(config);
  return id ? { route: "/notes", search: { id }, module: "Notes" } : null;
}

/** A pick's config patch. */
export function pinNotePatch(id: string, label: string): Record<string, unknown> {
  return { [PINNED_NOTE_KEY]: id, [PINNED_LABEL_KEY]: label };
}

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

/** A block's text, spans joined. */
export function blockText(block: PinnedBlock): string {
  return "spans" in block ? block.spans.map((s) => s.text).join("") : block.text;
}

/**
 * The body under the title: Notes titles a note by its first line, so a first
 * block that says the title again is left out (the title row shows it). Empty
 * blocks are dropped.
 */
export function noteBody(blocks: readonly PinnedBlock[], title: string): PinnedBlock[] {
  const kept = blocks.filter((b) => collapse(blockText(b)) !== "");
  const own = collapse(title);
  const first = kept[0];
  if (first && own && collapse(blockText(first)) === own) return kept.slice(1);
  return kept;
}

/** The shaped note for the tile: its display title and its body. */
export function shapePinnedNote(input: {
  id: string;
  title: string;
  folder: string | null;
  archived: boolean;
  blocks: readonly PinnedBlock[];
}): PinnedNote {
  const title = collapse(input.title);
  return {
    id: input.id,
    title: displayTitle(title),
    folder: input.folder ? collapse(input.folder) || null : null,
    archived: input.archived,
    blocks: noteBody(input.blocks, title),
  };
}

/** Whether a tile with these rights may tick (view only, or an archived note, can't). */
export function canTick(canWrite: boolean, note: Pick<PinnedNote, "archived">): boolean {
  return canWrite && !note.archived;
}

/** The note's checklist items with a tick applied over the read (shown until the next read). */
export function withTicks(
  blocks: readonly PinnedBlock[],
  ticks: ReadonlyMap<number, boolean>,
): PinnedBlock[] {
  if (ticks.size === 0) return blocks as PinnedBlock[];
  return blocks.map((b) =>
    b.kind === "check" && ticks.has(b.index) ? { ...b, checked: ticks.get(b.index) === true } : b,
  );
}

// ── The flow (studio `pnFlow`) ──────────────────────────────────────────────

/** A line of note text: 14 px on 21 (the studio's `.g5nb`). */
export const NOTE_LINE_H = 21;
/** Space above a heading that isn't first in its column. */
export const HEADING_GAP = 10;
/** Space above any other block that isn't first. */
export const BLOCK_GAP = 4;
/** "Continues in the note" at the bottom. */
export const CONTINUES_H = 28;
/** Columns sit this far apart. */
export const COLUMN_GAP = 40;
/** A column is never wider than this (a reading measure). */
export const COLUMN_MAX = 720;
/** At most this many columns. */
const COLUMNS_MAX = 4;
/** A cut paragraph keeps at least this many lines. */
const CUT_MIN_LINES = 2;

/** How many columns a width takes, and each one's width (none wider than 720 px). */
export function noteColumns(innerWidth: number): { count: number; width: number } {
  const count = Math.min(
    COLUMNS_MAX,
    Math.max(1, Math.ceil((innerWidth + COLUMN_GAP) / (COLUMN_MAX + COLUMN_GAP))),
  );
  return {
    count,
    width: Math.max(0, Math.floor((innerWidth - COLUMN_GAP * (count - 1)) / count)),
  };
}

/** The space above a block: none first in a column, 10 above a heading, else 4. */
export function gapAbove(kind: PinnedBlockKind, first: boolean): number {
  if (first) return 0;
  return kind === "h" ? HEADING_GAP : BLOCK_GAP;
}

/** A block to flow: its kind and its measured height (without the space above). */
export interface FlowItem {
  kind: PinnedBlockKind;
  height: number;
}

export interface NoteFlow {
  /** Block indexes per column, top to bottom. */
  columns: number[][];
  /** The paragraph cut at a whole line, and how many lines it keeps. */
  cut: { index: number; lines: number } | null;
  /** Something is left: "Continues in the note". */
  more: boolean;
}

/** A block fits where it is: a heading also needs a line of what follows under it. */
function fitsHere(item: FlowItem, h: number, rem: number, more: boolean): boolean {
  if (h > rem) return false;
  return !(item.kind === "h" && more && h + NOTE_LINE_H + HEADING_GAP > rem);
}

/**
 * Lines a block keeps when it's cut here, or null: the last column's paragraph
 * keeps whole lines (two at least), and a block too tall for a whole column
 * keeps what fits (one at least).
 */
function cutLines(item: FlowItem, first: boolean, last: boolean, rem: number): number | null {
  if (!first && !(last && item.kind === "p")) return null;
  const lines = Math.floor((rem - gapAbove(item.kind, first)) / NOTE_LINE_H);
  return lines >= (first ? 1 : CUT_MIN_LINES) ? lines : null;
}

/** One column from block `start`, `room` tall: what it holds, where the next starts, a cut. */
function fillColumn(items: readonly FlowItem[], start: number, room: number, last: boolean) {
  const col: number[] = [];
  let rem = room;
  let i = start;
  while (i < items.length) {
    const item = items[i] as FlowItem;
    const first = col.length === 0;
    const h = item.height + gapAbove(item.kind, first);
    if (fitsHere(item, h, rem, i + 1 < items.length)) {
      col.push(i);
      rem -= h;
      i++;
      continue;
    }
    const lines = cutLines(item, first, last, rem);
    if (lines !== null) return { col: [...col, i], next: i + 1, cut: { index: i, lines } };
    break;
  }
  // A heading never ends a column: it goes on to the next one (or to Continues).
  const end = col[col.length - 1];
  if (i < items.length && col.length > 1 && end !== undefined && items[end]?.kind === "h") {
    col.pop();
    i--;
  }
  return { col, next: i, cut: null };
}

function flowOnce(items: readonly FlowItem[], count: number, height: number, footH: number) {
  const columns: number[][] = [];
  let cut: NoteFlow["cut"] = null;
  let i = 0;
  for (let c = 0; c < count && i < items.length && cut === null; c++) {
    const last = c === count - 1;
    const filled = fillColumn(items, i, height - (last ? footH : 0), last);
    columns.push(filled.col);
    i = filled.next;
    cut = filled.cut;
  }
  while (columns.length < count) columns.push([]);
  return { columns, cut, done: i >= items.length && cut === null };
}

/**
 * Fill `count` columns `height` tall with whole blocks. When the whole note
 * doesn't fit, the flow runs again with room kept for "Continues in the note"
 * at the bottom of the last column.
 */
export function flowNote(items: readonly FlowItem[], count: number, height: number): NoteFlow {
  const all = flowOnce(items, count, height, 0);
  if (all.done) return { columns: all.columns, cut: null, more: false };
  const some = flowOnce(items, count, height, CONTINUES_H);
  return { columns: some.columns, cut: some.cut, more: true };
}

// ── Copy (the studio's words) ───────────────────────────────────────────────

export const PINNED_COPY = {
  name: "Pinned note",
  continues: "Continues in the note",
  unset: "Pin a note to keep it here",
  choose: "Choose a note",
  gone: "The note was deleted",
  chooseAnother: "Choose another",
  empty: "This note is empty",
  error: "Couldn't load the note",
  viewOnly: "View only",
  archived: "Archived",
  /** The item isn't in the note as it was read (edited, moved or removed). */
  tickChanged: "That item changed in the note, so it wasn't ticked",
  tickFailed: "Couldn't save the tick",
} as const;

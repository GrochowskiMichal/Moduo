/**
 * HW-36 — the Recent notes widget's pure shaper (specs/home-widgets.md W33,
 * studio-group3.js `rnotesW`): Notes' recently touched notes as Home's rows,
 * last touched first. A row is the note's title (Notes' own "Untitled" when it
 * has none), a globe when it's published, its first line, and when it was
 * touched: the clock time today, else "Yesterday", the weekday, the date.
 *
 * Archived notes are left out (the read already leaves them out; this guards
 * any other caller). A page inside an archived note isn't itself marked
 * archived, so it still shows. Input rows come from `runtime.notesV2.recent`
 * (trashed already excluded, newest first).
 */

import { dayOffset, formatPastDay, formatTime } from "@/lib/time-format";

import { displayTitle } from "./title";

/** One row of `runtime.notesV2.recent`. */
export type RecentNoteRow = {
  id: string;
  title: string;
  bodyText: string;
  updatedAt: string;
  isArchived: boolean;
  publishedAt: string | null;
};

/** A Recent notes row on Home. */
export interface HomeNote {
  id: string;
  /** The title, or "Untitled". */
  title: string;
  /** The note's first line under its title; "" when it has none. */
  firstLine: string;
  /** "10:31" today, else "Yesterday", "Fri", "Dec 2". */
  touched: string;
  /** Published to the web: the row shows a globe. */
  published: boolean;
}

/** A first line longer than any tile shows; the row ends it with "…". */
const FIRST_LINE_MAX = 200;

/**
 * The note's first line under its title: the first line of its text that
 * isn't the title echoed back (Notes titles a note by its first line), with
 * its spaces collapsed.
 */
export function noteFirstLine(title: string, bodyText: string): string {
  const own = (title ?? "").replace(/\s+/g, " ").trim();
  const lines = (bodyText ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const first = lines[0] === own ? lines[1] : lines[0];
  if (!first) return "";
  return first.length > FIRST_LINE_MAX ? first.slice(0, FIRST_LINE_MAX).trimEnd() : first;
}

/** When a note was touched: the clock time today, else the day. Empty for a bad date. */
export function noteTouched(at: string, now: Date): string {
  const offset = dayOffset(at, now);
  if (Number.isNaN(offset)) return "";
  return offset === 0 ? formatTime(at) : formatPastDay(at, now);
}

const newestFirst = (a: RecentNoteRow, b: RecentNoteRow) =>
  a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id < b.id ? -1 : 1;

/** Recent notes' rows: archived ones left out, last touched first. */
export function shapeRecentNotes(rows: readonly RecentNoteRow[], now: Date): HomeNote[] {
  return rows
    .filter((row) => !row.isArchived)
    .sort(newestFirst)
    .map((row) => ({
      id: row.id,
      title: displayTitle((row.title ?? "").trim()),
      firstLine: noteFirstLine(row.title, row.bodyText),
      touched: noteTouched(row.updatedAt, now),
      published: Boolean(row.publishedAt),
    }));
}

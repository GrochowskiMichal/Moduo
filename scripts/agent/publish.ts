/**
 * What the routines (routines.ts) share for writing to a shared place: the Mon–Sun UTC week, the
 * leak check every body passes before it leaves the machine, and the Moduo note writer. Moved out
 * of the retired weekly numbers script (2026-12-09).
 *
 * Run with bun (extensionless imports, like wt.ts).
 */

import type { Rpc } from "./moduo-sync";

const DAY = 86_400_000;

export interface Window {
  /** Monday 00:00 UTC, inclusive. */
  start: Date;
  /** The next Monday 00:00 UTC, exclusive. */
  end: Date;
}

/** The Mon–Sun UTC week starting `week` (YYYY-MM-DD, a Monday), or the last full one before `now`. */
export function weekWindow(now: Date, week?: string): Window {
  if (week !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week))
      throw new Error(`--week needs YYYY-MM-DD, got "${week}"`);
    const start = new Date(`${week}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || start.getUTCDay() !== 1)
      throw new Error(`--week must be a Monday, got ${week}`);
    return { start, end: new Date(start.getTime() + 7 * DAY) };
  }
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const sinceMonday = (new Date(today).getUTCDay() + 6) % 7;
  const end = new Date(today - sinceMonday * DAY);
  return { start: new Date(end.getTime() - 7 * DAY), end };
}

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Shapes of credentials that must never reach a note (the repo and the note may be quoted publicly). */
const SECRET_SHAPES: readonly RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bsk-[A-Za-z0-9-_]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\b(sb_secret|sb_publishable|mdo|moduo)_[A-Za-z0-9]{16,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
];

export function assertPublishable(markdown: string): void {
  const hit = SECRET_SHAPES.find((re) => re.test(markdown));
  if (hit)
    throw new Error(
      `The note looks like it carries a secret (${hit.source}); nothing was written.`,
    );
}

interface NoteRow {
  id: string;
  title: string;
}

/** notes_search / notes_list answer an array or `{ notes: [...] }`; either way, the rows. */
function rowsOf(answer: unknown): NoteRow[] {
  if (Array.isArray(answer)) return answer as NoteRow[];
  const notes = (answer as { notes?: unknown } | null)?.notes;
  return Array.isArray(notes) ? (notes as NoteRow[]) : [];
}

/** The live note titled exactly `title`, by full-text search (the tree listing stops at 200). */
async function findNote(rpc: Rpc, title: string): Promise<NoteRow | undefined> {
  const rows = rowsOf(await rpc("notes_search", { query: `"${title}"`, limit: 50 }));
  return rows.find((r) => r.title === title);
}

/** A top-level note that holds one child note per run (title + the text it starts with). */
export interface ParentNote {
  title: string;
  intro: string;
}

async function ensureParent(rpc: Rpc, parent: ParentNote): Promise<string> {
  const had = await findNote(rpc, parent.title);
  if (had) return had.id;
  const made = (await rpc("notes_create", {
    title: parent.title,
    markdown: parent.intro,
  })) as { id: string };
  return made.id;
}

/**
 * Writes a note titled `title` under the parent: updates it when it already exists (a re-run
 * replaces it), else creates it. Returns the note id and what happened.
 */
export async function writeNote(
  rpc: Rpc,
  title: string,
  markdown: string,
  parentNote: ParentNote,
): Promise<{ id: string; action: "created" | "updated" }> {
  assertPublishable(markdown);
  const parent = await ensureParent(rpc, parentNote);
  const had = await findNote(rpc, title);
  if (had) {
    await rpc("notes_update", { note_id: had.id, title, markdown });
    return { id: had.id, action: "updated" };
  }
  const made = (await rpc("notes_create", {
    title,
    markdown,
    parent_id: parent,
  })) as {
    id: string;
  };
  return { id: made.id, action: "created" };
}

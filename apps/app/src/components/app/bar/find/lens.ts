// A module's own filters above its results when Search is scoped to it (call 10 a, AC9).
//
// Each chip filters through an engine that already reads it, so no chip is for show:
// - Mail's chips write its operators into the line (`from:`, `has:attachment`, `after:`,
//   `is:unread`, MR-13); Mail's engine reads them.
// - Chat's From and In write `from:` and `in:`, which route ⌘K's Messages to Chat's own
//   search (CF-9); a day has no typed form, so Date opens Chat's search page on the query.
// - Tasks' chips filter the rows through this computer's copy of Tasks (status, assignee,
//   project, due), as the Tasks list does.
// - Notes', Calendar's and Contacts' chips go to the server as `search_all`'s filters
//   (SN-15): each module's search narrows its own rows before it ranks and cuts them.

import {
  SEARCH_NOTE_SECTIONS,
  type SearchAllRow,
  type SearchFilters,
  type SearchSpan,
} from "@contracts/search";
import type { TaskStatusCategory } from "@contracts/vocabularies";

import type { BarModuleId } from "../scope";

export type LensChip =
  /** Writes an operator into the line (`from:`); on while the line holds it with a value. */
  | { id: string; label: string; kind: "operator"; token: string }
  /** Adds or removes a whole token (`has:attachment`); on while the line holds it. */
  | { id: string; label: string; kind: "toggle"; token: string }
  /** Opens the module's own search page on the query (Chat's days). */
  | { id: string; label: string; kind: "page" }
  /** A menu of values filtering the rows through this computer's copy (Tasks). */
  | { id: TaskLensKey; label: string; kind: "menu" }
  /** A menu of values the server filters by (SN-15): `choices` names the filter whose
   *  values `search_filter_choices` lists; a span chip offers fixed spans instead. */
  | { id: ServerLensKey; label: string; kind: "server"; choices: string | null };

export type TaskLensKey = "status" | "assignee" | "project" | "due";

/** The server chips' keys. One lens holds one module's (it resets when the scope changes). */
export type ServerLensKey =
  "folder" | "tag" | "edited" | "calendar" | "date" | "company" | "contactStatus";

export const LENS: Partial<Record<BarModuleId, readonly LensChip[]>> = {
  tasks: [
    { id: "status", label: "Status", kind: "menu" },
    { id: "assignee", label: "Assignee", kind: "menu" },
    { id: "project", label: "Project", kind: "menu" },
    { id: "due", label: "Due", kind: "menu" },
  ],
  email: [
    { id: "from", label: "From", kind: "operator", token: "from:" },
    { id: "attachment", label: "Has attachment", kind: "toggle", token: "has:attachment" },
    { id: "date", label: "Date", kind: "operator", token: "after:" },
    { id: "unread", label: "Unread", kind: "toggle", token: "is:unread" },
  ],
  chat: [
    { id: "from", label: "From", kind: "operator", token: "from:" },
    { id: "in", label: "In", kind: "operator", token: "in:" },
    { id: "date", label: "Date", kind: "page" },
  ],
  notes: [
    { id: "folder", label: "Folder", kind: "server", choices: "folder" },
    { id: "tag", label: "Tags", kind: "server", choices: "tag" },
    { id: "edited", label: "Edited", kind: "server", choices: null },
  ],
  calendar: [
    { id: "calendar", label: "Calendar", kind: "server", choices: "calendar" },
    { id: "date", label: "Date", kind: "server", choices: null },
  ],
  contacts: [
    { id: "company", label: "Company", kind: "server", choices: "company" },
    { id: "tag", label: "Tag", kind: "server", choices: "tag" },
    { id: "contactStatus", label: "Status", kind: "server", choices: "status" },
  ],
};

const tokenRe = (token: string, withValue: boolean) =>
  new RegExp(
    `(^|\\s)${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${withValue ? "\\S" : "(?=\\s|$)"}`,
    "i",
  );

/** Whether a chip reads as on for this line. */
export function lensChipOn(chip: LensChip, query: string): boolean {
  if (chip.kind === "toggle") return tokenRe(chip.token, false).test(query);
  if (chip.kind === "operator") return tokenRe(chip.token, true).test(query);
  return false;
}

/** The line after pressing an operator or toggle chip (the caret goes to the end). */
export function applyLensChip(chip: LensChip, query: string): string {
  if (chip.kind === "toggle") {
    const re = tokenRe(chip.token, false);
    if (re.test(query))
      return query
        .replace(re, "$1")
        .replace(/\s{2,}/g, " ")
        .trim();
    return `${query.trimEnd()}${query.trim() ? " " : ""}${chip.token}`;
  }
  if (chip.kind === "operator") {
    if (tokenRe(chip.token, true).test(query)) return query;
    return `${query.trimEnd()}${query.trim() ? " " : ""}${chip.token}`;
  }
  return query;
}

// ── Tasks: filtering through this computer's copy ────────────────────────────

export type TaskFacts = {
  category: TaskStatusCategory;
  assigneeId: string | null;
  projectId: string;
  /** YYYY-MM-DD, or null with no due date. */
  dueOn: string | null;
};

export type DueChoice = "overdue" | "today" | "week" | "none";

export type TaskLens = {
  status?: TaskStatusCategory;
  /** A member's id, or "none" for Unassigned. */
  assignee?: string;
  project?: string;
  due?: DueChoice;
};

/** The scoped module's picks: Tasks' (filtered here) or a server module's (SN-15). */
export type FindLens = TaskLens & Partial<Record<ServerLensKey, string>>;

export const DUE_LABEL: Record<DueChoice, string> = {
  overdue: "Overdue",
  today: "Today",
  week: "Next 7 days",
  none: "No date",
};

export const STATUS_LABEL: Record<TaskStatusCategory, string> = {
  backlog: "Backlog",
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  wont_do: "Won't do",
};

export function taskLensActive(lens: FindLens): boolean {
  return Object.values(lens).some((v) => v !== undefined);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function dueMatches(dueOn: string | null, choice: DueChoice, today: string): boolean {
  if (choice === "none") return dueOn === null;
  if (dueOn === null) return false;
  if (choice === "overdue") return dueOn < today;
  if (choice === "today") return dueOn === today;
  return dueOn >= today && dueOn <= addDays(today, 7);
}

/**
 * The rows a Tasks lens keeps. A set filter keeps only tasks this computer knows and that
 * match; Project also keeps that project's own row. `today` is the local YYYY-MM-DD.
 */
export function applyTaskLens(
  rows: readonly SearchAllRow[],
  lens: TaskLens,
  facts: ReadonlyMap<string, TaskFacts>,
  today: string,
): SearchAllRow[] {
  if (!taskLensActive(lens)) return [...rows];
  return rows.filter((row) => {
    if (row.entity_type !== "task") {
      const projectRow = row.entity_type === "bucket" || row.entity_type === "project";
      const onlyProject = lens.project && !lens.status && !lens.assignee && !lens.due;
      return projectRow && !!onlyProject && row.entity_id === lens.project;
    }
    const f = facts.get(row.entity_id);
    if (!f) return false;
    if (lens.status && f.category !== lens.status) return false;
    if (lens.assignee && (f.assigneeId ?? "none") !== lens.assignee) return false;
    if (lens.project && f.projectId !== lens.project) return false;
    if (lens.due && !dueMatches(f.dueOn, lens.due, today)) return false;
    return true;
  });
}

// ── Notes, Calendar, Contacts: filtering on the server (SN-15) ──────────────

export type EditedChoice = "today" | "week" | "month" | "older";
export type DateChoice = "today" | "week" | "upcoming" | "past";

export const EDITED_LABEL: Record<EditedChoice, string> = {
  today: "Today",
  week: "Past 7 days",
  month: "Past 30 days",
  older: "Older",
};

export const DATE_LABEL: Record<DateChoice, string> = {
  today: "Today",
  week: "Next 7 days",
  upcoming: "Upcoming",
  past: "Past",
};

const SECTION_LABEL: Record<(typeof SEARCH_NOTE_SECTIONS)[number], string> = {
  inbox: "Inbox",
  pages: "Pages",
};

/** Notes' folder words besides a page: the frame's Inbox and Pages. */
export const FOLDER_SECTIONS = SEARCH_NOTE_SECTIONS.map((value) => ({
  value,
  label: SECTION_LABEL[value],
}));

/** Contacts' "No status" pick (the server reads it as ""). Every write lower-cases a
 *  status, so no stored one can be "NONE". */
export const NO_STATUS = "NONE";

/** Local midnight `days` from today's, as an instant. */
function dayStart(now: Date, days: number): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return d.toISOString();
}

function editedSpan(choice: string, now: Date): SearchSpan | undefined {
  if (choice === "today") return { from: dayStart(now, 0) };
  if (choice === "week") return { from: dayStart(now, -7) };
  if (choice === "month") return { from: dayStart(now, -30) };
  if (choice === "older") return { to: dayStart(now, -30) };
  return undefined;
}

function dateSpan(choice: string, now: Date): SearchSpan | undefined {
  if (choice === "today") return { from: dayStart(now, 0), to: dayStart(now, 1) };
  if (choice === "week") return { from: dayStart(now, 0), to: dayStart(now, 8) };
  if (choice === "upcoming") return { from: now.toISOString() };
  if (choice === "past") return { to: now.toISOString() };
  return undefined;
}

/** Drops unset keys, so an untouched module sends nothing. */
function defined<T extends Record<string, unknown>>(part: T): T | undefined {
  const kept = Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined));
  return Object.keys(kept).length > 0 ? (kept as T) : undefined;
}

/**
 * The scoped module's picks as `search_all`'s filters (null when none is set). Spans are
 * instants from this computer's day: Edited's Today starts at local midnight.
 */
export function serverFilters(
  scope: BarModuleId,
  lens: FindLens,
  now: Date = new Date(),
): SearchFilters | null {
  if (scope === "notes") {
    const notes = defined({
      folder: lens.folder,
      tag: lens.tag,
      edited: lens.edited ? editedSpan(lens.edited, now) : undefined,
    });
    return notes ? { notes } : null;
  }
  if (scope === "calendar") {
    const calendar = defined({
      calendar: lens.calendar,
      date: lens.date ? dateSpan(lens.date, now) : undefined,
    });
    return calendar ? { calendar } : null;
  }
  if (scope === "contacts") {
    const status = lens.contactStatus;
    const contacts = defined({
      company: lens.company,
      tag: lens.tag,
      status: status === NO_STATUS ? "" : status,
    });
    return contacts ? { contacts } : null;
  }
  return null;
}

/**
 * A stable key for the scoped module's server picks ("" when none is set), so a search
 * re-runs when a pick changes, not on every draw; `serverFiltersOf` turns it back into
 * filters when the request leaves, with the spans as instants from that moment.
 */
export function serverFiltersKey(scope: BarModuleId, lens: FindLens): string {
  return serverFilters(scope, lens) ? JSON.stringify(lens) : "";
}

export function serverFiltersOf(scope: BarModuleId, key: string): SearchFilters | null {
  return key ? serverFilters(scope, JSON.parse(key) as FindLens) : null;
}

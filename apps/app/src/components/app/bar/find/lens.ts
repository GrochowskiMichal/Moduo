// A module's own filters above its results when Search is scoped to it (call 10 a, AC9).
//
// Each chip filters through an engine that already reads it, so no chip is for show:
// - Mail's chips write its operators into the line (`from:`, `has:attachment`, `after:`,
//   `is:unread`, MR-13); Mail's engine reads them.
// - Chat's From and In write `from:` and `in:`, which route ⌘K's Messages to Chat's own
//   search (CF-9); a day has no typed form, so Date opens Chat's search page on the query.
// - Tasks' chips filter the rows through this computer's copy of Tasks (status, assignee,
//   project, due), as the Tasks list does.
// Notes, Calendar and Contacts have no filter the search can read yet (search_all takes
// none), so they show none: see the SN-3 report.

import type { SearchAllRow } from "@contracts/search";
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
  | { id: TaskLensKey; label: string; kind: "menu" };

export type TaskLensKey = "status" | "assignee" | "project" | "due";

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

export function taskLensActive(lens: TaskLens): boolean {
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

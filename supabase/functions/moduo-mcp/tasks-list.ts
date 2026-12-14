/**
 * tasks_list's read and the subtask cascade (call 87) for the Tasks connector
 * module (modules/tasks.ts), outside modules/ so the drift gate reads only
 * tool definitions there. Both read only what they need: the list asks the
 * database for the tasks its filters keep, the cascade for one task's
 * subtasks.
 */

import {
  normalizeTaskStatusCategory,
  TASK_CLOSED_CATEGORIES,
  TASK_OPEN_CATEGORIES,
  TASK_STATUS_CATEGORIES,
} from "../_shared/contracts/vocabularies.ts";
import {
  type Assignee,
  filterByAssignee,
  LIST_PAGE,
  MAX_PAGE,
  orderByBucket,
  pageOf,
  parseAssignee,
  readAllPages,
  rowTaskState,
  topLevelOnly,
} from "../_shared/tasks-connector.ts";
import type { ToolContext } from "./registry.ts";
import {
  archivedProjectsOnce,
  clampLimit,
  dayOrThrow,
  forgetVisibility,
  isRowClosed,
  type Row,
  rows,
  seenAmong,
  str,
  TASK_EDGE_COLUMNS,
  UUID,
  visibleProjectsOnce,
  visibleTasksOnce,
} from "./tasks-helpers.ts";

/** The legacy status words read as their category (Backlog isn't "todo"). */
function categoryOfStatusWord(word: string): string {
  if (word === "archived") return "wont_do";
  return word;
}

function matchesCategory(t: Row, category: string): boolean {
  const state = rowTaskState(t);
  const cat = state.statusCategory ?? normalizeTaskStatusCategory(t.status === "archived" ? "wont_do" : t.status);
  if (category === "open") return cat === "todo" || cat === "in_progress";
  if (category === "closed") return cat === "done" || cat === "wont_do";
  return cat === category;
}

/** The categories a list's category stands for, as stored (status_category is
 *  NOT NULL and one of the five, CHECKed); null for a word that names none. */
function categoriesOf(category: string): string[] | null {
  if (category === "open") return [...TASK_OPEN_CATEGORIES];
  if (category === "closed") return [...TASK_CLOSED_CATEGORIES];
  return (TASK_STATUS_CATEGORIES as readonly string[]).includes(category) ? [category] : null;
}

/** YYYY-MM-DD moved by `days`, or null for a day no calendar has
 *  (2026-02-31, 2026-13-45): those keep the plain text comparison only. */
function shiftDay(day: string, days: number): string | null {
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day) return null;
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** What a summary row (and the list's filters and order) read of a task:
 *  everything but the description and the rest of the full shape. */
const SUMMARY_TASK_COLUMNS =
  "id, number, title, status, status_category, status_id, priority, assignee_id, owner_id, bucket_id, section_id, team_id, due_on, due_time, due_date, scheduled_at, completed_at, parent_id, position";

type ListFilters = {
  projectId: string;
  sectionId: string;
  teamId: string;
  areaId: string;
  assignee: Assignee;
  category: string;
  fromDay: string;
  toDay: string;
  full: boolean;
};

/** tasks_list's arguments, read and checked (a bad day throws its message). */
function listFilters(args: Row, projectId: string): ListFilters {
  const from = str(args, "completed_from", false);
  const to = str(args, "completed_to", false);
  const fromDay = from ? dayOrThrow(from, "completed_from") : "";
  const toDay = to ? dayOrThrow(to, "completed_to") : "";
  const legacy = typeof args.status === "string"
    ? (args.status === "open" ? "open" : categoryOfStatusWord(args.status))
    : null;
  return {
    projectId,
    sectionId: str(args, "section_id", false),
    teamId: str(args, "team_id", false),
    areaId: str(args, "area_id", false),
    assignee: parseAssignee(args.assignee),
    category: typeof args.category === "string" ? args.category : legacy ?? (from || to ? "closed" : "open"),
    fromDay,
    toDay,
    full: args.fields === "full",
  };
}

/**
 * The tasks the filters keep, every page. The filters go to the database so
 * only those tasks are read (summary rows without their descriptions); each is
 * applied again after (keepListed), exactly as before: what the database is
 * asked is never narrower than the rule, only the read is smaller.
 */
function readFiltered(ctx: ToolContext, f: ListFilters): Promise<Row[]> {
  return readAllPages<Row>((a, b) => {
    let q = ctx.db.from("tasks").select(f.full ? "*" : SUMMARY_TASK_COLUMNS)
      .eq("workspace_id", ctx.key.workspaceId).is("deleted_at", null);
    // Not a uuid matches no task; asking Postgres would fail the read instead.
    if (UUID.test(f.projectId)) q = q.eq("bucket_id", f.projectId);
    if (UUID.test(f.sectionId)) q = q.eq("section_id", f.sectionId);
    if (UUID.test(f.teamId)) q = q.eq("team_id", f.teamId);
    if (f.assignee === "me") q = q.eq("assignee_id", ctx.key.createdBy);
    const categories = categoriesOf(f.category);
    if (categories) q = q.in("status_category", categories);
    // A day's margin each way: whatever zone the database compares in,
    // nothing the exact day rule keeps is left out.
    const after = f.fromDay ? shiftDay(f.fromDay, -1) : null;
    const before = f.toDay ? shiftDay(f.toDay, 2) : null;
    if (after) q = q.gte("completed_at", after);
    if (before) q = q.lt("completed_at", before);
    return q.order("id").range(a, b);
  });
}

/** The list's own rules, in the order they always ran. */
function keepListed(pool: Row[], f: ListFilters, me: string, top: boolean, buckets: Row[]): Row[] {
  let list = filterByAssignee(pool, f.assignee, me);
  if (f.projectId) list = list.filter((t) => t.bucket_id === f.projectId);
  if (f.sectionId) list = list.filter((t) => t.section_id === f.sectionId);
  if (f.teamId) list = list.filter((t) => t.team_id === f.teamId);
  list = list.filter((t) => matchesCategory(t, f.category));
  if (f.fromDay) list = list.filter((t) => t.completed_at && String(t.completed_at).slice(0, 10) >= f.fromDay);
  if (f.toDay) list = list.filter((t) => t.completed_at && String(t.completed_at).slice(0, 10) <= f.toDay);
  if (top) list = topLevelOnly(list, new Set(list.map((t) => t.id)));
  if (f.areaId) {
    const inArea = new Set(buckets.filter((b) => b.area_id === f.areaId).map((b) => b.id));
    list = list.filter((t) => inArea.has(t.bucket_id));
  }
  return list;
}

export type ListedPage = {
  /** The page, in the app's order. */
  list: Row[];
  full: boolean;
  /** Archived projects (TV-U6): their tasks are marked project_archived. */
  archived: Set<string>;
  buckets: Row[];
  /** Projects the person can see (for the summary rows' names; empty for full rows). */
  seenProjects: Set<string>;
};

/** tasks_list's page: the tasks the person sees that the filters keep, in the
 *  app's order, paged. `projectId` is project_id or the older bucket_id. */
export async function listedPage(ctx: ToolContext, args: Row, projectId: string): Promise<ListedPage> {
  const f = listFilters(args, projectId);
  const [found, visible, buckets, archived, seenProjects] = await Promise.all([
    readFiltered(ctx, f),
    visibleTasksOnce(ctx),
    rows(ctx.db.from("buckets").select("id, name, position, is_system, group_label, area_id")
      .eq("workspace_id", ctx.key.workspaceId).is("deleted_at", null)),
    archivedProjectsOnce(ctx),
    f.full ? Promise.resolve(new Set<string>()) : visibleProjectsOnce(ctx),
  ]);
  // TV-U6: an archived project's tasks only with include_archived (labelled).
  const pool = found.filter((t) => visible.has(t.id) && (args.include_archived === true || !archived.has(t.bucket_id)));
  const list = pageOf(
    orderByBucket(keepListed(pool, f, ctx.key.createdBy, args.top_level === true, buckets), buckets),
    args.offset,
    clampLimit(args, f.full ? LIST_PAGE.full : LIST_PAGE.summary, MAX_PAGE),
  );
  return { list, full: f.full, archived, buckets, seenProjects };
}

/** How many subtasks the cascade finishes at once. */
const FINISH_AT_ONCE = 8;

/**
 * Call 87, as the app does: finishing a top-level task that isn't a repeat
 * finishes its open subtasks, the ones the key's person can edit (a refused
 * one stays open and isn't counted). `finish` sends one subtask's status
 * (the tool names its RPC, so the key-lane check sees it). Only the task's
 * own subtasks are read, and they are sent FINISH_AT_ONCE at a time: each is
 * its own row and its own op, so their order changes nothing but the trail's
 * timestamps (they are still asked for in the old order: live projects'
 * first, then archived ones', each by id).
 */
export async function finishOpenSubtasks(
  ctx: ToolContext,
  before: Row,
  after: Row,
  finish: (subtaskId: string) => PromiseLike<{ error: unknown }>,
): Promise<number> {
  if (after?.status_category !== "done" || isRowClosed(before) || before.parent_id || before.recurrence) {
    return 0;
  }
  // The write before this may have handed tasks on: visibility is read again.
  forgetVisibility(ctx);
  const [children, archived] = await Promise.all([
    readAllPages<Row>((from, to) =>
      ctx.db.from("tasks").select(TASK_EDGE_COLUMNS).eq("workspace_id", ctx.key.workspaceId)
        .eq("parent_id", before.id).is("deleted_at", null).order("id").range(from, to)),
    archivedProjectsOnce(ctx),
  ]);
  const open = children.filter((t) => !isRowClosed(t));
  const seen = await seenAmong(ctx, open.map((t) => t.id as string));
  // Subtasks in an archived project finish too, as in the app.
  const work = [
    ...open.filter((t) => !archived.has(t.bucket_id)),
    ...open.filter((t) => archived.has(t.bucket_id)),
  ].filter((t) => seen.has(t.id));
  let finished = 0;
  // At most FINISH_AT_ONCE ops in flight; asked for in order.
  for (let i = 0; i < work.length; i += FINISH_AT_ONCE) {
    const results = await Promise.all(work.slice(i, i + FINISH_AT_ONCE).map((t) => finish(t.id as string)));
    finished += results.filter((res) => !res.error).length;
  }
  return finished;
}

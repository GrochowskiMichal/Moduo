// HW-15 — W37 View's Tasks sources (specs/home-widgets.md, studio-group1.js
// `viewW`, studio-group4.js `urgencyW`): a saved view or a place (My tasks,
// All, Upcoming, a project) as Tasks itself shows it, drawn with Tasks' row,
// and the "by urgency" face's four boxes. Pure: no React, no IO.
//
// The chain is the Tasks page's: the place's scope, the view's Filter, the
// done / Won't do / Backlog rules (a Status or Completed filter that asks for
// them lets them in), subtasks under a listed parent left to it, then the
// view's Order. Open tasks only otherwise: Home lists what's left to do.

import { isOpenTask, taskCategoryOf } from "@contracts/vocabularies";

import { dayOffset } from "../../lib/time-format";
import { inboxOf } from "./derived";
import type { OrderDirection, TaskOrder } from "./display";
import { orderTasks } from "./display";
import {
  filterTasks,
  showsArchived,
  showsBacklog,
  showsDone,
  type TaskFilterContext,
} from "./filters";
import { blockedTaskIds, rowDateOf } from "./helpers";
import { type FocusRow, homeTaskRow } from "./home";
import type { Bucket, Task, TaskQueueEntry, TasksModuleBundle, TaskWaitingEntry } from "./model";
import { allView, myTasksView, orderMyTasks } from "./my-tasks";
import { queueEntriesOf } from "./queue";
import { teamIdsOf } from "./teams";
import { inUpcoming } from "./upcoming";
import { type TaskView, viewPlace, viewPrefsOf } from "./views";

/** A View's Tasks source (features/dashboard/view-source.ts). */
export type ViewTasksSource = { kind: "tasks-view"; viewId: string } | { kind: "tasks-place"; place: string };

/** The places a View can show besides a project, with Tasks' own names. */
export const VIEW_TASK_PLACES: readonly { place: "mine" | "upcoming" | "all"; name: string }[] = [
  { place: "mine", name: "My tasks" },
  { place: "upcoming", name: "Upcoming" },
  { place: "all", name: "All" },
];

const placeName = (place: string) => VIEW_TASK_PLACES.find((p) => p.place === place)?.name;

const bytewise = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export type ViewTaskList = {
  /** The title row's name: the view's, the place's or the project's. */
  name: string;
  rows: FocusRow[];
};

/** The projects a View can show: live, never an Inbox, in name order. */
export function viewProjects(buckets: readonly Bucket[]): Bucket[] {
  return buckets
    .filter((b) => !b.deletedAt && !b.isSystem)
    .sort((a, b) => a.name.localeCompare(b.name) || bytewise(a.id, b.id));
}

/** The saved views a View can show: live, yours first, then shared, by name. */
export function viewChoices(views: readonly TaskView[], me: string | null): TaskView[] {
  const live = views.filter((v) => !v.deletedAt);
  const mine = live.filter((v) => v.ownerId === me);
  const shared = live.filter((v) => v.ownerId !== me);
  const byName = (a: TaskView, b: TaskView) => a.name.localeCompare(b.name) || bytewise(a.id, b.id);
  return [...mine.sort(byName), ...shared.sort(byName)];
}

/**
 * The rows a View shows for a Tasks source, or null when its saved view or
 * project is gone (or was never one you can see). `checked` holds tasks
 * checked off on Home this visit by the row they were on (H27 a): they keep
 * that place, struck through, after the list drops them.
 */
export function viewTaskRows(input: {
  source: ViewTasksSource;
  bundle: TasksModuleBundle;
  views: readonly TaskView[];
  queue: readonly TaskQueueEntry[];
  waiting: readonly TaskWaitingEntry[];
  /** Task id → its finished files (the Attachments filter). */
  files?: ReadonlyMap<string, number>;
  userId: string | null;
  now: Date;
  checked?: ReadonlyMap<string, number>;
}): ViewTaskList | null {
  const { bundle, now, userId } = input;
  const buckets = bundle.buckets.filter((b) => !b.deletedAt);
  const bucketOf = new Map(buckets.map((b) => [b.id, b]));

  // The place, its name, and the view's Filter and Order.
  let place: string;
  let name: string;
  let filters: TaskView["filters"] = [];
  let order: TaskOrder = "manual";
  let orderDir: OrderDirection = "asc";
  if (input.source.kind === "tasks-view") {
    const { viewId } = input.source;
    const view = input.views.find((v) => v.id === viewId && !v.deletedAt);
    if (!view) return null;
    place = viewPlace(view);
    name = view.name;
    const prefs = viewPrefsOf(view);
    filters = prefs.filters;
    order = prefs.order;
    orderDir = prefs.orderDir;
  } else {
    place = input.source.place;
    const own = placeName(place) ?? bucketOf.get(place)?.name;
    if (!own) return null;
    name = own;
  }
  const isProject = !placeName(place);
  if (isProject && !bucketOf.get(place)) return null;

  const conditions = Array.isArray(filters) ? filters : [];
  const withDone = showsDone(conditions);
  const withArchived = showsArchived(conditions);
  const withBacklog = showsBacklog(conditions);
  const tasks = bundle.tasks.filter((t) => !t.deletedAt);
  const live = (t: Task) => t.status !== "archived" || withArchived;

  // The place's scope, as the Tasks page builds it.
  const inbox = inboxOf(bundle.buckets, userId);
  const myTeams = teamIdsOf(bundle.teamMembers ?? [], userId);
  let scope: Task[];
  if (place === "all") scope = allView(tasks, inbox?.id ?? null, live);
  else if (place === "mine") scope = myTasksView(tasks, userId, () => withArchived);
  else if (place === "upcoming") scope = tasks.filter((t) => inUpcoming(t, { me: userId, myTeams }, now));
  else scope = tasks.filter((t) => t.bucketId === place && live(t));

  // The view's Filter, with what the matcher needs beyond the row.
  const tagsOf = new Map<string, string[]>();
  for (const link of bundle.tagLinks) {
    if (link.entityType !== "task") continue;
    const list = tagsOf.get(link.entityId);
    if (list) list.push(link.tagId);
    else tagsOf.set(link.entityId, [link.tagId]);
  }
  const queued = new Set(queueEntriesOf([...input.queue], userId).map((e) => e.taskId));
  const blocked = blockedTaskIds(tasks, bundle.taskRelations);
  const parents = new Set(tasks.filter((t) => t.parentId).map((t) => t.parentId as string));
  const waitingOf = new Map<string, string[]>();
  for (const w of input.waiting) {
    const list = waitingOf.get(w.taskId);
    if (list) list.push(w.kind);
    else waitingOf.set(w.taskId, [w.kind]);
  }
  const ctx: TaskFilterContext = {
    now,
    tagIdsOf: (id) => tagsOf.get(id) ?? [],
    isQueued: (id) => queued.has(id),
    isBlocked: (id) => blocked.has(id),
    hasSubtasks: (id) => parents.has(id),
    attachmentCount: (id) => input.files?.get(id) ?? 0,
    waitingKindsOf: (id) => waitingOf.get(id) ?? [],
    inboxId: inbox?.id ?? null,
  };
  const filtered = filterTasks(scope, conditions, ctx).filter((t) => {
    const category = taskCategoryOf(t);
    if (category === "done") return withDone;
    if (category === "wont_do") return withArchived;
    if (category === "backlog") return withBacklog;
    return true;
  });

  // A subtask whose parent is listed stays with it (Tasks nests it there).
  const listed = new Set(filtered.map((t) => t.id));
  const tops = filtered.filter((t) => !t.parentId || !listed.has(t.parentId));

  // The view's Order; Manual is the place's own order.
  let ordered: Task[];
  if (order !== "manual") ordered = orderTasks(tops, order, orderDir);
  else if (place === "mine") {
    ordered = orderMyTasks(tops, new Set(waitingOf.keys()));
  } else if (place === "upcoming") {
    const at = (t: Task) => rowDateOf(t)?.getTime() ?? Number.POSITIVE_INFINITY;
    ordered = [...tops].sort((a, b) => at(a) - at(b) || bytewise(a.position, b.position));
  } else ordered = [...tops].sort((a, b) => bytewise(a.position, b.position));

  // Checked here: kept in place, struck through, until you leave Home.
  const checked = input.checked ?? new Map<string, number>();
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const shown = new Set(ordered.map((t) => t.id));
  const kept = [...checked].filter(([id]) => !shown.has(id) && byId.has(id)).sort((a, b) => a[1] - b[1]);
  for (const [id, index] of kept) {
    const t = byId.get(id);
    if (t) ordered.splice(Math.min(Math.max(0, index), ordered.length), 0, t);
  }

  return {
    name,
    rows: ordered.map((t) => homeTaskRow(t, bucketOf, now, checked.has(t.id) && !isOpenTask(t))),
  };
}

// ── by urgency (group 4's `urgencyW`) ───────────────────────────────────────

export type UrgencyKey = "now" | "schedule" | "handoff" | "later";

export type UrgencyBox = { key: UrgencyKey; name: string; rows: FocusRow[] };

const BOXES: readonly { key: UrgencyKey; name: string }[] = [
  { key: "now", name: "Now" },
  { key: "schedule", name: "Schedule" },
  { key: "handoff", name: "Hand off" },
  { key: "later", name: "Later" },
];

/**
 * Urgent: due tomorrow or sooner (late included). Important: high or medium
 * priority. Agent's choice, deferred (the studio names the boxes, not the rule).
 */
export function urgencyOf(task: Task, now: Date): UrgencyKey {
  const due = task.dueDate ? dayOffset(task.dueDate, now) : Number.NaN;
  const urgent = Number.isFinite(due) && due <= 1;
  const important = task.priority === "high" || task.priority === "medium";
  if (urgent && important) return "now";
  if (important) return "schedule";
  if (urgent) return "handoff";
  return "later";
}

/** The same list in four boxes, each in the list's own order. */
export function urgencyBoxes(rows: readonly FocusRow[], now: Date): UrgencyBox[] {
  const out = BOXES.map((b) => ({ ...b, rows: [] as FocusRow[] }));
  const at = new Map(out.map((b) => [b.key, b]));
  for (const row of rows) at.get(urgencyOf(row.task, now))?.rows.push(row);
  return out;
}

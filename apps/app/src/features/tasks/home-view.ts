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

import type { FilterCondition } from "../../components/ui/filter-model";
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
export type ViewTasksSource =
  { kind: "tasks-view"; viewId: string } | { kind: "tasks-place"; place: string };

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

type ViewTaskInput = {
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
};

/** Where the list lives, its name, and the view's Filter and Order. */
type Resolved = {
  place: string;
  name: string;
  filters: FilterCondition[];
  order: TaskOrder;
  orderDir: OrderDirection;
};

/** The source's place and name, or null when its view or project is gone. */
function resolveSource(
  source: ViewTasksSource,
  views: readonly TaskView[],
  bucketOf: ReadonlyMap<string, Bucket>,
): Resolved | null {
  let resolved: Resolved;
  if (source.kind === "tasks-view") {
    const view = views.find((v) => v.id === source.viewId && !v.deletedAt);
    if (!view) return null;
    const prefs = viewPrefsOf(view);
    resolved = {
      place: viewPlace(view),
      name: view.name,
      filters: Array.isArray(prefs.filters) ? prefs.filters : [],
      order: prefs.order,
      orderDir: prefs.orderDir,
    };
  } else {
    const name = placeName(source.place) ?? bucketOf.get(source.place)?.name;
    if (!name) return null;
    resolved = { place: source.place, name, filters: [], order: "manual", orderDir: "asc" };
  }
  // A view of a project that's gone is gone too.
  if (!placeName(resolved.place) && !bucketOf.get(resolved.place)) return null;
  return resolved;
}

function groupBy<T>(items: readonly T[], key: (t: T) => string, value: (t: T) => string) {
  const out = new Map<string, string[]>();
  for (const item of items) {
    const k = key(item);
    const list = out.get(k);
    if (list) list.push(value(item));
    else out.set(k, [value(item)]);
  }
  return out;
}

/** What the Filter's matcher needs beyond the row. */
function filterContext(input: ViewTaskInput, tasks: readonly Task[], inboxId: string | null) {
  const { bundle, userId } = input;
  const links = bundle.tagLinks.filter((l) => l.entityType === "task");
  const tagsOf = groupBy(
    links,
    (l) => l.entityId,
    (l) => l.tagId,
  );
  const queued = new Set(queueEntriesOf([...input.queue], userId).map((e) => e.taskId));
  const blocked = blockedTaskIds([...tasks], bundle.taskRelations);
  const parents = new Set(tasks.flatMap((t) => (t.parentId ? [t.parentId] : [])));
  const waitingOf = groupBy(
    input.waiting,
    (w) => w.taskId,
    (w) => w.kind,
  );
  const ctx: TaskFilterContext = {
    now: input.now,
    tagIdsOf: (id) => tagsOf.get(id) ?? [],
    isQueued: (id) => queued.has(id),
    isBlocked: (id) => blocked.has(id),
    hasSubtasks: (id) => parents.has(id),
    attachmentCount: (id) => input.files?.get(id) ?? 0,
    waitingKindsOf: (id) => waitingOf.get(id) ?? [],
    inboxId,
  };
  return { ctx, waiting: new Set(waitingOf.keys()) };
}

/** The place's own tasks, as the Tasks page scopes it. */
function scopeOf(
  place: string,
  input: ViewTaskInput,
  tasks: Task[],
  inboxId: string | null,
  withArchived: boolean,
): Task[] {
  const { userId, now } = input;
  const live = (t: Task) => t.status !== "archived" || withArchived;
  if (place === "all") return allView(tasks, inboxId, live);
  if (place === "mine") return myTasksView(tasks, userId, () => withArchived);
  if (place === "upcoming") {
    const myTeams = teamIdsOf(input.bundle.teamMembers ?? [], userId);
    return tasks.filter((t) => inUpcoming(t, { me: userId, myTeams }, now));
  }
  return tasks.filter((t) => t.bucketId === place && live(t));
}

/** The view's Order; Manual is the place's own order. */
function orderOf(tops: Task[], r: Resolved, waiting: ReadonlySet<string>): Task[] {
  if (r.order !== "manual") return orderTasks(tops, r.order, r.orderDir);
  if (r.place === "mine") return orderMyTasks(tops, new Set(waiting));
  if (r.place === "upcoming") {
    const at = (t: Task) => rowDateOf(t)?.getTime() ?? Number.POSITIVE_INFINITY;
    return [...tops].sort((a, b) => at(a) - at(b) || bytewise(a.position, b.position));
  }
  return [...tops].sort((a, b) => bytewise(a.position, b.position));
}

/** Checked here: kept in place, struck through, until you leave Home. */
function keepChecked(
  ordered: Task[],
  tasks: readonly Task[],
  checked: ReadonlyMap<string, number>,
): Task[] {
  const out = [...ordered];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const shown = new Set(out.map((t) => t.id));
  const kept = [...checked]
    .filter(([id]) => !shown.has(id) && byId.has(id))
    .sort((a, b) => a[1] - b[1]);
  for (const [id, index] of kept) {
    const t = byId.get(id);
    if (t) out.splice(Math.min(Math.max(0, index), out.length), 0, t);
  }
  return out;
}

/**
 * The rows a View shows for a Tasks source, or null when its saved view or
 * project is gone (or was never one you can see). `checked` holds tasks
 * checked off on Home this visit by the row they were on (H27 a): they keep
 * that place, struck through, after the list drops them.
 */
export function viewTaskRows(input: ViewTaskInput): ViewTaskList | null {
  const { bundle, now, userId } = input;
  const bucketOf = new Map(bundle.buckets.filter((b) => !b.deletedAt).map((b) => [b.id, b]));
  const resolved = resolveSource(input.source, input.views, bucketOf);
  if (!resolved) return null;

  const conditions = resolved.filters;
  // "Status is <a project's own status>" names its category through the status (MOD-240).
  const statusById = new Map((bundle.statuses ?? []).map((s) => [s.id, s]));
  const categoryOf = (id: string) => statusById.get(id)?.category;
  const shows = {
    done: showsDone(conditions, categoryOf),
    wont_do: showsArchived(conditions, categoryOf),
    backlog: showsBacklog(conditions, categoryOf),
  };
  const tasks = bundle.tasks.filter((t) => !t.deletedAt);
  const inboxId = inboxOf(bundle.buckets, userId)?.id ?? null;
  const scope = scopeOf(resolved.place, input, tasks, inboxId, shows.wont_do);
  const { ctx, waiting } = filterContext(input, tasks, inboxId);
  const filtered = filterTasks(scope, conditions, ctx).filter((t) => {
    const category = taskCategoryOf(t);
    return category === "done" || category === "wont_do" || category === "backlog"
      ? shows[category]
      : true;
  });

  // A subtask whose parent is listed stays with it (Tasks nests it there).
  const listed = new Set(filtered.map((t) => t.id));
  const tops = filtered.filter((t) => !t.parentId || !listed.has(t.parentId));
  const checked = input.checked ?? new Map<string, number>();
  const ordered = keepChecked(orderOf(tops, resolved, waiting), tasks, checked);
  return {
    name: resolved.name,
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

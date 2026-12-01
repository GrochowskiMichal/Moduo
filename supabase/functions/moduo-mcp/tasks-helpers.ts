/**
 * Shared reads and argument helpers for the Tasks connector module
 * (modules/tasks.ts). They live outside modules/ so the drift gate that
 * collects tool names reads only tool definitions.
 *
 * Workspace scoping comes from the key, never from tool args. Reads run as
 * service_role (RLS bypassed), so every query here filters on
 * ctx.key.workspaceId and every task or project passes the creator's gate
 * (share_visible_ids / perm_can_see_entity). Something the key's person can't
 * see reads exactly like something that isn't there.
 */

import { isAnwProposableOp, isClosedTask, isOpenTask, pickTagColor } from "../_shared/contracts/vocabularies.ts";
import {
  queueTaskIds,
  readAllPages,
  rowTaskState,
  type ShapeData,
  shapeTask,
  subtaskCounts,
} from "../_shared/tasks-connector.ts";
import type { ToolContext } from "./registry.ts";
import { forget, held, once } from "./request-memo.ts";
import { visibleIds } from "./share.ts";
import { resolveTaskRef, TASK_NOT_FOUND, workspaceTaskKey } from "./task-ref.ts";

// Handles live in task-ref.ts (share.ts resolves them too); the Tasks tools
// keep importing them from here.
export { HANDLE, resolveTaskRef, TASK_NOT_FOUND, workspaceTaskKey } from "./task-ref.ts";

// deno-lint-ignore no-explicit-any
export type Row = Record<string, any>;

/** The same as TASK_NOT_FOUND (task-ref.ts), for a project. */
export const PROJECT_NOT_FOUND = "That project isn't in this workspace.";

// The creator's "completed" notification (TV-D1). The trail already says so
// through tasks.set_status, so agents don't get it twice (like the app's
// isTrailEntry).
export const NOTIFICATION_ONLY_OP = "tasks.completed";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function str(args: Row, name: string, required = true): string {
  const v = args?.[name];
  if (typeof v === "string" && v.trim() !== "") return v.trim();
  if (!required) return "";
  throw new Error(`Missing required argument: ${name}`);
}

export function isoOrThrow(value: string, name: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`${name} must be an ISO 8601 datetime.`);
  return d.toISOString();
}

export function dayOrThrow(value: string, name: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${name} must be YYYY-MM-DD.`);
  return value;
}

export function clampLimit(args: Row, fallback: number, max: number): number {
  const v = Number(args?.limit);
  if (!Number.isFinite(v) || v <= 0) return fallback;
  return Math.min(Math.floor(v), max);
}

/** Projects archived in the app (TV-U6): they and their tasks stay out of every
 *  tool unless one asks for them (`include_archived`), and search finds them,
 *  labelled `project_archived` (REPLAN 78). */
export function archivedBucketIds(buckets: Row[]): Set<string> {
  return new Set(buckets.filter((b) => b.archived_at && !b.is_system).map((b) => b.id));
}

export async function rows(
  query: PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
): Promise<Row[]> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** An RPC's data, or its error's message thrown. */
export async function unwrap<T = unknown>(
  query: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as T;
}

/** At most this many ids in one `in.(…)`, so a request stays short (as
 *  account-erasure.ts's IN_BATCH). */
export const IN_BATCH = 100;

/** `read` for each batch of at most IN_BATCH ids, all at once; the answers
 *  joined in batch order. */
export async function inBatches<T>(ids: string[], read: (batch: string[]) => Promise<T[]>): Promise<T[]> {
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += IN_BATCH) batches.push(ids.slice(i, i + IN_BATCH));
  return (await Promise.all(batches.map(read))).flat();
}

/** The key creator's queue rows here (TV-D2): all of them, or only these
 *  tasks'. Before the migration: none. */
export async function myQueueRows(ctx: ToolContext, taskIds?: string[]): Promise<Row[]> {
  if (!taskIds) return await queueRead(ctx);
  return await inBatches(taskIds, (batch) => queueRead(ctx, batch));
}

async function queueRead(ctx: ToolContext, taskIds?: string[]): Promise<Row[]> {
  let query = ctx.db.from("task_queue")
    .select("id, task_id, position")
    .eq("workspace_id", ctx.key.workspaceId).eq("user_id", ctx.key.createdBy);
  if (taskIds) query = query.in("task_id", taskIds);
  const { data, error } = await query;
  if (error) {
    // PostgREST's "no such table" (PGRST205) or Postgres's (42P01): the
    // migration isn't there yet. Anything else is a real failure.
    const code = (error as { code?: string }).code;
    if ((code === "PGRST205" || code === "42P01") && /task_queue/.test(error.message ?? "")) return [];
    throw new Error(error.message);
  }
  return data ?? [];
}

/** The workspace's members (the owner is one too), with names and
 *  permissions. Read once per tool call (request-memo.ts). */
export function workspaceMembers(
  ctx: ToolContext,
): Promise<{ user_id: string; perms: string[] | null; name: string }[]> {
  return once(ctx, "members", async () => {
    const found = await rows(
      ctx.db.from("workspace_members")
        .select("user_id, perms, profiles(display_name)")
        .eq("workspace_id", ctx.key.workspaceId),
    );
    return found.map((m) => ({
      user_id: m.user_id as string,
      perms: (m.perms as string[] | null) ?? null,
      name: ((m.profiles?.display_name as string | null) ?? "").trim() || "Member",
    }));
  });
}

// ── Who can see what, read as little as a call needs ────────────────────────

const VISIBLE_TASKS = "visible:task";

/** Past this many tasks, one share_visible_ids read (every task the person
 *  can see) beats a perm_can_see_entity check per task. */
export const PER_TASK_CHECKS = 16;

/** Every task the key's person can see (share_visible_ids), once per call.
 *  For the reads that walk many tasks; one task is perm_can_see_entity's. */
export function visibleTasksOnce(ctx: ToolContext): Promise<Set<string>> {
  return once(ctx, VISIBLE_TASKS, () => visibleIds(ctx, "task"));
}

/** Every project the key's person can see, once per call. */
export function visibleProjectsOnce(ctx: ToolContext): Promise<Set<string>> {
  return once(ctx, "visible:bucket", () => visibleIds(ctx, "bucket"));
}

/** A write may change who sees a task (a hand-over into someone else's
 *  Inbox): the answer after it reads visibility again. */
export function forgetVisibility(ctx: ToolContext): void {
  forget(ctx, VISIBLE_TASKS);
}

/**
 * Which of these tasks the key's person can see, by the creator's gate
 * (can_access view, the rule share_visible_ids applies to every task): the
 * whole visible set when the call already read it or there are many, else one
 * perm_can_see_entity per task, all at once. Existence (live, this workspace)
 * is the caller's read.
 */
export async function seenAmong(ctx: ToolContext, ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set();
  const whole = held<Set<string>>(ctx, VISIBLE_TASKS)
    ?? (unique.length > PER_TASK_CHECKS ? visibleTasksOnce(ctx) : null);
  if (whole) {
    const all = await whole;
    return new Set(unique.filter((id) => all.has(id)));
  }
  const answers = await Promise.all(unique.map((id) =>
    ctx.db.rpc("perm_can_see_entity", { p_workspace_id: ctx.key.workspaceId, p_type: "task", p_id: id })
  ));
  const out = new Set<string>();
  answers.forEach((answer, i) => {
    if (answer.error) throw new Error(answer.error.message);
    if (answer.data === true) out.add(unique[i]!);
  });
  return out;
}

/** The workspace's archived projects (TV-U6), once per call. */
export function archivedProjectsOnce(ctx: ToolContext): Promise<Set<string>> {
  return once(ctx, "archived_buckets", async () =>
    archivedBucketIds(await rows(
      ctx.db.from("buckets").select("id, archived_at, is_system")
        .eq("workspace_id", ctx.key.workspaceId).is("deleted_at", null).not("archived_at", "is", null),
    )));
}

/** What a task around a shaped one needs: state, project, parent, handle, title. */
export const TASK_EDGE_COLUMNS = "id, number, title, status, status_category, bucket_id, parent_id";

/** shapeTask's context for a handful of tasks, plus what tasks_get lists. */
export type ShapeContext = ShapeData & {
  byId: Map<string, Row>;
  /** The shaped tasks as they are now, by id (deleted ones absent). */
  rows: Map<string, Row>;
  /** Shaped tasks the key's person can see (live or in an archived project). */
  seen: Set<string>;
  /** Seen tasks in an archived project (TV-U6). */
  archived: Set<string>;
  /** The key creator's queue among the shaped tasks, in order (TV-D2). */
  queue: string[];
  /** Edges where a shaped task is the blocked one, by id. */
  blockedBy: Row[];
  /** Edges where a shaped task is the blocker (only with `edges`), by id. */
  blocking: Row[];
  /** Live, visible subtasks of the shaped tasks, by id. */
  children: Row[];
  taskKey: string | null;
};

export type ShapeInput = {
  /** The tasks to shape. */
  ids: string[];
  /** Their rows when the caller has them (an op's answer, a list's page). */
  rows?: Row[];
  /** `rows` were just read live from this workspace and their person sees them. */
  seen?: boolean;
  /** Also the edges where they block (tasks_get's `blocking`). */
  edges?: boolean;
  /** The key creator's queue rows, when already read. */
  queueRows?: Row[];
};

const uniq = (ids: unknown[]): string[] =>
  [...new Set(ids.filter((id): id is string => typeof id === "string" && id !== ""))];

const NO_ROWS = Promise.resolve([] as Row[]);

/** Every page of the workspace's `table` rows whose `column` is one of `ids`
 *  (and `kind`'s entity_type, for links), by id; IN_BATCH ids a request. */
async function rowsAmong(
  ctx: ToolContext,
  table: string,
  select: string,
  column: string,
  ids: string[],
  opts: { live?: boolean; kind?: string } = {},
): Promise<Row[]> {
  const found = await inBatches(ids, (batch) =>
    readAllPages<Row>((from, to) => {
      let q = ctx.db.from(table).select(select).eq("workspace_id", ctx.key.workspaceId);
      if (opts.live) q = q.is("deleted_at", null);
      if (opts.kind) q = q.eq("entity_type", opts.kind);
      return q.in(column, batch).order("id").range(from, to);
    }));
  // Batches each come by id; joined, they're put back in one order.
  return ids.length > IN_BATCH ? found.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) : found;
}

/** Live tasks by id, with what a task around a shaped one needs. */
function edgeTasks(ctx: ToolContext, ids: string[]): Promise<Row[]> {
  return ids.length ? rowsAmong(ctx, "tasks", TASK_EDGE_COLUMNS, "id", ids, { live: true }) : NO_ROWS;
}

/** The first wave: the shaped tasks (as they are now, unless the caller just
 *  read them), their tags, edges, subtasks, queue rows and early-known
 *  parents, who sees the tasks and those parents, and the per-call reads. */
async function readAround(ctx: ToolContext, ids: string[], input: ShapeInput) {
  const trusted = input.seen && input.rows ? input.rows : null;
  const idSet = new Set(ids);
  const earlyParents = uniq((input.rows ?? []).map((r) => r.parent_id)).filter((p) => !idSet.has(p));
  const shaped = trusted
    ? Promise.resolve(trusted)
    : rowsAmong(ctx, "tasks", input.rows ? TASK_EDGE_COLUMNS : "*", "id", ids, { live: true });
  const relation = "id, blocker_task_id, blocked_task_id";
  const [fresh, seen, links, blockedBy, blocking, children, queueRows, archivedProjects, members, taskKey, parents] =
    await Promise.all([
      shaped,
      seenAmong(ctx, [...(trusted ? [] : ids), ...earlyParents]),
      rowsAmong(ctx, "tag_links", "id, tag_id, entity_id", "entity_id", ids, { kind: "task" }),
      rowsAmong(ctx, "task_relations", relation, "blocked_task_id", ids),
      input.edges ? rowsAmong(ctx, "task_relations", relation, "blocker_task_id", ids) : NO_ROWS,
      rowsAmong(ctx, "tasks", TASK_EDGE_COLUMNS, "parent_id", ids, { live: true }),
      input.queueRows ? Promise.resolve(input.queueRows) : myQueueRows(ctx, ids),
      archivedProjectsOnce(ctx),
      workspaceMembers(ctx),
      workspaceTaskKey(ctx),
      edgeTasks(ctx, earlyParents),
    ]);
  const loaded = new Map<string, Row>();
  for (const r of [...parents, ...children, ...fresh]) loaded.set(r.id, r);
  const visible = new Set<string>([...(trusted ?? []).map((r) => r.id as string), ...seen]);
  const checked = new Set<string>([...(trusted ? trusted.map((r) => r.id as string) : ids), ...earlyParents]);
  return { fresh, links, blockedBy, blocking, children, queueRows, archivedProjects, members, taskKey, loaded, visible, checked };
}

type Around = Awaited<ReturnType<typeof readAround>>;

/** The second wave: the tasks at the other end of an edge and parents the
 *  first wave couldn't name, who sees them and the subtasks, the tag names. */
async function readFarEnds(ctx: ToolContext, a: Around): Promise<Row[]> {
  const toRead = uniq([
    ...a.blockedBy.map((r) => r.blocker_task_id),
    ...a.blocking.map((r) => r.blocked_task_id),
    ...a.fresh.map((r) => r.parent_id),
  ]).filter((id) => !a.loaded.has(id) && !a.checked.has(id));
  const toCheck = uniq([
    ...toRead,
    ...a.children.filter((c) => !a.archivedProjects.has(c.bucket_id)).map((c) => c.id),
  ]).filter((id) => !a.checked.has(id));
  const tagIds = uniq(a.links.map((l) => l.tag_id));
  const [more, seenMore, tags] = await Promise.all([
    edgeTasks(ctx, toRead),
    seenAmong(ctx, toCheck),
    inBatches(tagIds, (batch) =>
      rows(ctx.db.from("tags").select("id, name").eq("workspace_id", ctx.key.workspaceId)
        .is("deleted_at", null).in("id", batch))),
  ]);
  for (const r of more) if (!a.loaded.has(r.id)) a.loaded.set(r.id, r);
  for (const id of seenMore) a.visible.add(id);
  return tags;
}

/** Tag names per task, in link order, for tasks the key's person can see (TV-D16). */
function tagsOf(links: Row[], tags: Row[], seen: Set<string>): Map<string, string[]> {
  const tagName = new Map(tags.map((t) => [t.id, t.name as string]));
  const out = new Map<string, string[]>();
  for (const link of links) {
    const name = tagName.get(link.tag_id);
    if (!name || !seen.has(link.entity_id)) continue;
    out.set(link.entity_id, [...(out.get(link.entity_id) ?? []), name]);
  }
  return out;
}

function emptyContext(): ShapeContext {
  return {
    byId: new Map(), rows: new Map(), seen: new Set(), archived: new Set(), blockedIds: new Set(),
    blockedBy: [], blocking: [], children: [], taskTags: new Map(), subtaskCounts: new Map(),
    names: new Map(), queue: [], queuedByMe: new Set(), taskKey: null,
  };
}

/**
 * Exactly the context shapeTask / shapeTaskSummary read for these tasks, and
 * nothing about the rest of the workspace: their tags, the edges blocking
 * them, their subtasks, their parents, the caller's queue rows for them, and
 * who can see each of those. Two waves of parallel reads. "Live" is what
 * the whole-workspace load used to mean: not deleted, in this workspace, seen
 * by the key's person, and not in an archived project.
 */
export async function shapeContext(ctx: ToolContext, input: ShapeInput): Promise<ShapeContext> {
  const ids = uniq(input.ids);
  if (!ids.length) return emptyContext(); // nothing to shape: nothing to read
  const a = await readAround(ctx, ids, input);
  const tags = await readFarEnds(ctx, a);
  const live = (id: string): boolean => {
    const r = a.loaded.get(id);
    return !!r && a.visible.has(id) && !a.archivedProjects.has(r.bucket_id);
  };
  const freshById = new Map(a.fresh.map((r) => [r.id as string, r]));
  const seen = new Set(ids.filter((id) => freshById.has(id) && a.visible.has(id)));
  // A backlog blocker still blocks (TV-D9): only finished ones don't.
  const blockedIds = new Set(
    a.blockedBy.filter((r) =>
      live(r.blocked_task_id) && live(r.blocker_task_id)
      && !isClosedTask(rowTaskState(a.loaded.get(r.blocker_task_id)!))
    ).map((r) => r.blocked_task_id as string),
  );
  const children = a.children.filter((c) => live(c.id));
  // TV-D2: the key creator's own queue, in order (live, visible tasks only).
  const queue = queueTaskIds(a.queueRows as { id: string; task_id: string; position: string }[],
    new Set(ids.filter(live)));
  return {
    byId: new Map([...a.loaded].filter(([id]) => live(id))),
    rows: freshById,
    seen,
    archived: new Set([...seen].filter((id) => a.archivedProjects.has(freshById.get(id)!.bucket_id))),
    blockedIds,
    blockedBy: a.blockedBy,
    blocking: a.blocking,
    children,
    taskTags: tagsOf(a.links, tags, seen),
    subtaskCounts: subtaskCounts(children),
    names: new Map(a.members.map((m) => [m.user_id, m.name])),
    queue,
    queuedByMe: new Set(queue),
    taskKey: a.taskKey,
  };
}

/** The key creator's queue, shaped, in order. */
export async function shapedQueue(ctx: ToolContext): Promise<Row[]> {
  const queueRows = await myQueueRows(ctx);
  const data = await shapeContext(ctx, { ids: queueRows.map((r) => r.task_id), queueRows });
  const now = new Date();
  // A queued task deleted between the reads is left out, like any gone task.
  return data.queue.filter((id) => data.rows.has(id)).map((id) => shapeTask(data.rows.get(id)!, data, now));
}

/** One live task the key's person can see (by uuid or handle), or not found.
 *  The row and the person's gate (perm_can_see_entity) are read together. */
export async function fetchTask(ctx: ToolContext, ref: string): Promise<Row> {
  const id = await resolveTaskRef(ctx, ref);
  const [{ data, error }, seen] = await Promise.all([
    ctx.db.from("tasks").select("*")
      .eq("workspace_id", ctx.key.workspaceId).eq("id", id).is("deleted_at", null),
    ctx.db.rpc("perm_can_see_entity", { p_workspace_id: ctx.key.workspaceId, p_type: "task", p_id: id }),
  ]);
  // Not an id Postgres reads (22P02): there's no such task.
  if (error && (error as { code?: string }).code === "22P02") throw new Error(TASK_NOT_FOUND);
  if (error) throw new Error(error.message);
  const found = (data ?? []) as Row[];
  if (!found.length) throw new Error(TASK_NOT_FOUND);
  // Service role sees every row: only tasks shared with the key's creator exist.
  if (seen.error) throw new Error(seen.error.message);
  if (seen.data !== true) throw new Error(TASK_NOT_FOUND);
  return found[0]!;
}

/** A live project the key's person can see, or not found. */
export async function fetchProject(ctx: ToolContext, id: string): Promise<Row> {
  if (!UUID.test(id)) throw new Error(PROJECT_NOT_FOUND);
  const [found, seen] = await Promise.all([
    rows(
      ctx.db.from("buckets").select("*")
        .eq("workspace_id", ctx.key.workspaceId).eq("id", id).is("deleted_at", null),
    ),
    ctx.db.rpc("perm_can_see_entity", { p_workspace_id: ctx.key.workspaceId, p_type: "bucket", p_id: id }),
  ]);
  if (!found.length) throw new Error(PROJECT_NOT_FOUND);
  if (seen.error) throw new Error(seen.error.message);
  if (seen.data !== true) throw new Error(PROJECT_NOT_FOUND);
  return found[0]!;
}

/**
 * ANW-8 (decision 11): a key bound to an active D.I. with Pencil for the op's
 * module (Tasks; ANW-10: Calendar for a calendar_op_*) proposes a proposable
 * op instead of calling it (ANW is on: `di` is loaded only then).
 */
export function proposesInstead(ctx: ToolContext, fn: string): boolean {
  const di = ctx.key.di;
  const module = fn.startsWith("calendar_op_") ? "calendar" : "tasks";
  return di?.state === "active" && di.mandate?.[module] === "pencil" && isAnwProposableOp(fn);
}

/**
 * Propose `fn` with its resolved arguments (anw_op_propose posts the message
 * in the D.I. channel); answers with the proposal, not a task.
 */
export async function proposeOp(ctx: ToolContext, fn: string, args: Row, reason?: string | null): Promise<Row> {
  const { data, error } = await ctx.db.rpc("anw_op_propose", {
    p_workspace_id: ctx.key.workspaceId,
    p_op_name: fn,
    p_args: args,
    p_reason: typeof reason === "string" && reason.trim() !== "" ? reason.trim() : null,
  });
  if (error) throw new Error(error.message);
  const p = (data ?? {}) as Row;
  const person = ctx.key.di?.person ?? "your person";
  return {
    proposed: true,
    proposal_id: p.id ?? null,
    state: p.state ?? "pending",
    message_id: p.message_id ?? null,
    note: fn.startsWith("calendar_op_")
      ? `Proposed, not applied: ${person}, whose calendar it is, decides by replying in the D.I. channel; a new or moved event shows on their calendar as a dashed block until then. Check it with anw_proposal_status.`
      : `Proposed, not applied: ${person} or someone who can edit it decides by replying in the D.I. channel. Check it with anw_proposal_status.`,
  };
}

/**
 * Call a tasks_op_* RPC that answers with a task (or tasks), and shape it (the
 * first row only). Write the RPC name literally at each call (`callOp(ctx, "…"`):
 * api-keys.test.ts finds a tool's key lanes by that text, so a helper that takes
 * the name as an argument hides the call from it.
 */
export async function callOp(ctx: ToolContext, fn: string, args: Row): Promise<Row> {
  if (proposesInstead(ctx, fn)) return proposeOp(ctx, fn, args);
  const { data, error } = await ctx.db.rpc(fn, {
    p_workspace_id: ctx.key.workspaceId,
    ...args,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("The operation returned nothing.");
  return shapeOne(ctx, row);
}

/** A task row as agents see it, with the context it needs (shapeContext). A
 *  row the key's person can't see any more (a hand-over into someone else's
 *  Inbox) comes back as its handle and id only. */
export async function shapeOne(ctx: ToolContext, row: Row): Promise<Row> {
  forgetVisibility(ctx);
  const data = await shapeContext(ctx, { ids: [row.id], rows: [row] });
  if (!data.seen.has(row.id)) {
    return {
      ...(data.taskKey && row.number != null ? { handle: `${data.taskKey}-${row.number}` } : {}),
      id: row.id,
      note: "Handed on: it's no longer in your view.",
    };
  }
  return shapeTask(row, data, new Date(), true);
}

/** At most this many tags get a colour in one call (the first call after this
 *  shipped may find many made before it). */
export const COLOUR_TAGS_PER_CALL = 50;

/**
 * MOD-93: give every live tag without a colour the hue the app would have
 * given it. The ops make a tag from a name alone (tasks_op_tag, a template's
 * tags), while the app picks a colour when it makes one (pickTagColor), so a
 * tag an agent made used to stay colourless. Tags are coloured oldest first,
 * each counting the ones before it, so the hues spread as in the app; that
 * also colours the ones made before this fix. Nobody ever chooses "no colour"
 * (a recolour always names a hue), so a null is only ever a missing pick.
 * Colouring a tag is editing it, so it happens only for someone who may edit
 * the workspace's tags (perm_can_tag, the check the tags policy makes for the
 * app), at most COLOUR_TAGS_PER_CALL a call. Best effort: the call that made
 * the tag has already succeeded, and an uncoloured tag still shows in the
 * default hue.
 */
export async function colourBareTags(ctx: ToolContext): Promise<void> {
  const ws = ctx.key.workspaceId;
  try {
    const may = await ctx.db.rpc("perm_can_tag", { p_workspace_id: ws });
    if (may.error || may.data !== true) return;
    // The work list: the oldest colourless tags, at most a call's worth.
    const bare = await rows(
      ctx.db.from("tags").select("id").eq("workspace_id", ws).is("deleted_at", null).is("color", null)
        .order("created_at", { ascending: true }).order("id", { ascending: true })
        .limit(COLOUR_TAGS_PER_CALL),
    );
    if (!bare.length) return;
    // Only then the hues in use, which pickTagColor counts.
    const coloured: { color: string | null }[] = (await rows(
      ctx.db.from("tags").select("color").eq("workspace_id", ws).is("deleted_at", null).not("color", "is", null),
    )).map((t) => ({ color: t.color }));
    for (const tag of bare) {
      const color = pickTagColor(coloured);
      // Only while it's still bare: a person may have just picked one.
      const { data, error } = await ctx.db.from("tags").update({ color })
        .eq("workspace_id", ws).eq("id", tag.id).is("color", null).select("id");
      if (error) return;
      // A hue someone picked meanwhile isn't known here, so it isn't counted.
      if (data?.length) coloured.push({ color });
    }
  } catch {
    // Reading the tags failed: they keep the default hue until the next call.
  }
}

/** Open, not closed: the one rule (TV-D9). */
export function isRowOpen(t: Row): boolean {
  return isOpenTask(rowTaskState(t));
}
export function isRowClosed(t: Row): boolean {
  return isClosedTask(rowTaskState(t));
}

/** The repeat an agent sends: an RRULE string, or {rrule, mode}, or null. */
export function recurrenceFromArg(value: unknown): Row | null {
  if (value === null) return null;
  if (typeof value === "string") {
    const rule = value.trim().replace(/^RRULE:/i, "");
    if (!rule) throw new Error("repeat must be an RRULE like FREQ=WEEKLY;BYDAY=TU.");
    return { rrule: rule };
  }
  if (value && typeof value === "object") {
    const v = value as Row;
    const rule = typeof v.rrule === "string" ? v.rrule.trim().replace(/^RRULE:/i, "") : "";
    if (!rule) throw new Error("repeat must be an RRULE like FREQ=WEEKLY;BYDAY=TU.");
    return v.mode ? { rrule: rule, mode: v.mode } : { rrule: rule };
  }
  throw new Error("repeat must be an RRULE like FREQ=WEEKLY;BYDAY=TU.");
}

// ── A repeat's end, as the app writes it (HV-15 509-4) ──────────────────────
//
// The app's engines (recurrence-engine.ts, SQL tasks__rrule_floating) read
// UNTIL's digits as the wall clock of the person whose zone rolls the repeat
// over (tasks__zone_of: the assignee, else the owner), and the picker writes
// "Ends on Dec 15" as UNTIL=20261215T235959Z. An agent writes RFC 5545: an
// UNTIL with a Z is a real UTC instant. So the connector rewrites it to that
// person's wall clock (Z kept, the picker's convention); an UNTIL without a Z
// is already local (Z added); a date alone means through that day (23:59:59).

const UNTIL_PART = /(^|;)(\s*UNTIL\s*=\s*)([0-9]{8})(?:T([0-9]{6})(Z?))?(?=;|$)/i;

/** The wall clock of `at` in `zone` as YYYYMMDDTHHMMSS (UTC for an unknown zone). */
function wallDigits(at: Date, zone: string): string {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(at);
  } catch {
    return wallDigits(at, "UTC");
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year").padStart(4, "0")}${get("month")}${get("day")}T${get("hour")}${get("minute")}${get("second")}`;
}

/** The rule with its UNTIL as `zone`'s wall clock, the form the app stores. */
export function untilToWallClock(rrule: string, zone: string): string {
  const m = rrule.match(UNTIL_PART);
  if (!m) return rrule;
  const [, lead = "", key = "", day = "", time, z] = m;
  let digits: string;
  if (!time) {
    digits = `${day}T235959`;
  } else if (z) {
    const at = new Date(Date.UTC(
      Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)),
      Number(time.slice(0, 2)), Number(time.slice(2, 4)), Number(time.slice(4, 6)),
    ));
    if (Number.isNaN(at.getTime())) return rrule;
    digits = wallDigits(at, zone);
  } else {
    digits = `${day}T${time}`;
  }
  return rrule.replace(UNTIL_PART, `${lead}${key}${digits}Z`);
}

/** The zone a person's repeats roll over in (SQL tasks__zone_of): Time & region's, else UTC. */
export async function personZone(ctx: ToolContext, userId: string | null | undefined): Promise<string> {
  if (!userId) return "UTC";
  const { data, error } = await ctx.db.from("user_preferences").select("time_zone").eq("user_id", userId).maybeSingle();
  if (error) throw new Error((error as { message?: string }).message ?? "Couldn't read the time zone.");
  const zone = (data as Row | null)?.time_zone;
  return typeof zone === "string" && zone.trim() !== "" ? zone : "UTC";
}

/** The UNTIL value of a rule as written (digits, T, Z), or null. */
function untilText(rrule: unknown): string | null {
  if (typeof rrule !== "string") return null;
  const m = rrule.match(UNTIL_PART);
  return m ? `${m[3]}${m[4] ? `T${m[4]}${m[5] ?? ""}` : ""}`.toUpperCase() : null;
}

/**
 * A repeat from an agent with its UNTIL in `person`'s wall clock (the zone is
 * read only when there is an UNTIL). `stored` is the task's current repeat: an
 * UNTIL sent back exactly as the connector read it (already wall clock) stays.
 */
export async function recurrenceInZone(
  ctx: ToolContext,
  rec: Row | null,
  person: string | null | undefined,
  stored?: Row | null,
): Promise<Row | null> {
  if (!rec || typeof rec.rrule !== "string") return rec;
  const until = untilText(rec.rrule);
  if (!until || until === untilText(stored?.rrule)) return rec;
  return { ...rec, rrule: untilToWallClock(rec.rrule, await personZone(ctx, person)) };
}

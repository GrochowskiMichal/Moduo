/**
 * Shaping a task reads only that task's context (tasks-helpers.ts
 * shapeContext), never the whole workspace: a single-task write or read on a
 * big workspace makes a fixed, small number of requests, and none of them
 * pages through every task. Also what the context still has to get right
 * (blockers, subtasks, tags, the queue) by the old rules: live = not deleted,
 * seen by the key's person, not in an archived project.
 */

import { describe, expect, it, rs } from "@rstest/core";

// tasks.ts pulls rrule from esm.sh, which only Deno can load; nothing here uses it.
rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

import { tasksConnectorModule } from "./modules/tasks.ts";
import type { ToolContext } from "./registry.ts";

type Row = Record<string, unknown>;
type Filter = { op: string; column: string; value: unknown };
/** One request a tool sent: a table read (with its filters) or an RPC. */
type Request = { table?: string; rpc?: string; filters: Filter[]; select?: string };

const WS = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const LIVE = "33333333-3333-4333-8333-333333333333";
const ARCHIVED = "44444444-4444-4444-8444-444444444444";

function fakeDb(tables: Record<string, Row[]>, rpcs: Record<string, (a: Row) => unknown>) {
  const requests: Request[] = [];
  function from(table: string) {
    const req: Request = { table, filters: [] };
    let window: [number, number] | null = null;
    const add = (op: string) => (column: string, value: unknown) => {
      req.filters.push({ op, column, value });
      return q;
    };
    const q: Record<string, unknown> & PromiseLike<unknown> = {
      select: (cols?: string) => ((req.select = cols ?? "*"), q),
      eq: add("eq"),
      is: add("eq"),
      neq: add("neq"),
      in: add("in"),
      gte: add("gte"),
      lt: add("lt"),
      not: (column: string) => add("notnull")(column, null),
      order: () => q,
      limit: () => q,
      range: (a: number, b: number) => ((window = [a, b]), q),
      maybeSingle: () => q.then((r) => ({ data: (r as { data: Row[] }).data[0] ?? null, error: null })),
      then(resolve, reject) {
        requests.push(req);
        const holds = (row: Row, f: Filter) => {
          const x = row[f.column] ?? null;
          if (f.op === "eq") return x === f.value;
          if (f.op === "neq") return x !== f.value;
          if (f.op === "in") return (f.value as unknown[]).includes(x);
          if (f.op === "notnull") return x !== null;
          if (f.op === "gte") return x !== null && String(x) >= String(f.value);
          return x !== null && String(x) < String(f.value);
        };
        let all = (tables[table] ?? []).filter((row) => req.filters.every((f) => holds(row, f)));
        if (window) all = all.slice(window[0], Math.min(window[1] + 1, window[0] + 1000));
        // Copies, as a real answer is: a later write doesn't change a row already read.
        return Promise.resolve({ data: all.map((row) => ({ ...row })), error: null }).then(resolve, reject);
      },
    };
    return q;
  }
  async function rpc(fn: string, args: Row) {
    requests.push({ rpc: fn, filters: [] });
    const impl = rpcs[fn];
    if (!impl) return { data: null, error: { message: `unexpected rpc ${fn}` } };
    try {
      return { data: impl(args), error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  }
  return { db: { from, rpc }, requests };
}

const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const task = (n: number, extra: Row = {}): Row => ({
  id: id(n),
  number: n,
  workspace_id: WS,
  owner_id: ME,
  assignee_id: ME,
  creator_unknown: false,
  bucket_id: LIVE,
  title: `Task ${n}`,
  description: "A description long enough to cost something to download.",
  status: "todo",
  status_category: "todo",
  position: String(n).padStart(5, "0"),
  parent_id: null,
  deleted_at: null,
  ...extra,
});

/** A workspace of `count` tasks; task 1 has subtasks 2-4 (4 hidden), task 5 blocks task 1. */
function setup(count = 2_500) {
  const tables: Record<string, Row[]> = {
    workspaces: [{ id: WS, task_key: "MOD" }],
    tasks: Array.from({ length: count }, (_, i) => task(i + 1)),
    task_relations: [],
    tags: [{ id: "tag-1", workspace_id: WS, name: "board", color: "blue", deleted_at: null }],
    tag_links: [],
    task_queue: [],
    buckets: [
      { id: LIVE, workspace_id: WS, name: "Live", is_system: false, position: "a", archived_at: null, deleted_at: null },
      { id: ARCHIVED, workspace_id: WS, name: "Old", is_system: false, position: "b", archived_at: "2030-01-01", deleted_at: null },
    ],
    workspace_members: [{ workspace_id: WS, user_id: ME, perms: ["tasks.edit"], profiles: { display_name: "Ada" } }],
    module_activity: [],
    task_sessions: [],
    task_reminders: [],
    task_waiting: [],
  };
  for (const n of [2, 3, 4]) Object.assign(tables.tasks![n - 1]!, { parent_id: id(1) });
  tables.task_relations!.push({ id: "rel-1", workspace_id: WS, blocker_task_id: id(5), blocked_task_id: id(1) });
  const hidden = new Set([id(4)]);
  const visible = () => tables.tasks!.map((t) => t.id as string).filter((x) => !hidden.has(x));
  const write = (taskId: unknown, patch: Row) => {
    const t = tables.tasks!.find((x) => x.id === taskId)!;
    Object.assign(t, patch);
    return { ...t };
  };
  const fake = fakeDb(tables, {
    share_visible_ids: (a) => (a.p_resource_type === "bucket" ? [LIVE, ARCHIVED] : visible()),
    perm_can_see_entity: (a) => visible().includes(a.p_id as string) || [LIVE, ARCHIVED].includes(a.p_id as string),
    tasks_op_set_status: (a) => write(a.p_task_id, { status: a.p_status, status_category: a.p_status }),
    tasks_agent_sessions: () => [],
  });
  const ctx = (): ToolContext => ({
    key: { id: "key-1", workspaceId: WS, name: "Agent", createdBy: ME, scopes: { tasks: "edit" } },
    db: fake.db as unknown as ToolContext["db"],
  });
  return { tables, hidden, requests: fake.requests, ctx };
}

async function call(name: string, args: Row, ctx: ToolContext): Promise<any> {
  const tool = tasksConnectorModule.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} is not registered`);
  return tool.handler(args, ctx);
}

/** A read of the tasks table narrowed to named tasks (by id, parent or number). */
const narrowed = (r: Request) => r.filters.some((f) => ["id", "parent_id", "number"].includes(f.column));
const wholeTaskReads = (requests: Request[]) => requests.filter((r) => r.table === "tasks" && !narrowed(r));

describe("one task's tools read that task's context, not the workspace", () => {
  it("tasks_set_status on a 2,500-task workspace: no read of every task, no visible-id download", async () => {
    const { requests, ctx } = setup();
    const out = await call("tasks_set_status", { task_id: "MOD-1", status: "done" }, ctx());
    expect(out.also_finished).toBe(2); // subtasks 2 and 3; 4 is hidden
    expect(wholeTaskReads(requests)).toEqual([]);
    expect(requests.some((r) => r.rpc === "share_visible_ids")).toBe(false);
    // Pinned on purpose: a change here is a change in round trips. The handle
    // (2), the row and its gate (2), the op, the subtasks and the archived
    // projects (2), the open subtasks' gates (3), two finishes (at once), then
    // the answer's context: the row, its gate, tags, edges, subtasks, queue,
    // members (7), and the blocker's row with its and the subtasks' gates (5).
    expect(requests).toHaveLength(24);
  });

  it("tasks_get on a 2,500-task workspace: no read of every task, no visible-id download", async () => {
    const { requests, ctx } = setup();
    const got = await call("tasks_get", { task_id: id(1) }, ctx());
    expect(got.blocked).toBe(true);
    expect(got.subtask_count).toBe(2);
    expect(got.blockers.map((t: Row) => t.id)).toEqual([id(5)]);
    expect(got.subtasks.map((t: Row) => t.id)).toEqual([id(2), id(3)]);
    expect(wholeTaskReads(requests)).toEqual([]);
    expect(requests.some((r) => r.rpc === "share_visible_ids")).toBe(false);
    // Pinned: the row and its gate (2), the handle key (the context's), the
    // context (tags, both edges, subtasks, queue, archived projects, members:
    // 7) and its second wave (the blocker's row, its and the subtasks' gates:
    // 5), and tasks_get's own reads (5: trail, sessions, reminders, waits,
    // agent sessions).
    expect(requests).toHaveLength(20);
  });

  it("tasks_queue reads the queued tasks only", async () => {
    const { tables, requests, ctx } = setup();
    tables.task_queue!.push(
      { id: "q1", workspace_id: WS, user_id: ME, task_id: id(9), position: "b" },
      { id: "q2", workspace_id: WS, user_id: ME, task_id: id(7), position: "a" },
    );
    const { queue } = await call("tasks_queue", {}, ctx());
    expect(queue.map((t: Row) => t.id)).toEqual([id(7), id(9)]);
    expect(queue.every((t: Row) => t.queued_by_me === true)).toBe(true);
    expect(wholeTaskReads(requests)).toEqual([]);
    expect(requests.some((r) => r.rpc === "share_visible_ids")).toBe(false);
  });

  it("tasks_list asks the database for the project's open tasks, without descriptions", async () => {
    const { requests, ctx } = setup(30);
    const listed = await call("tasks_list", { project_id: LIVE }, ctx());
    expect(listed).toHaveLength(29); // task 4 is hidden
    const read = requests.find((r) => r.table === "tasks")!;
    expect(read.select).not.toContain("description");
    expect(read.filters).toEqual(expect.arrayContaining([
      { op: "eq", column: "bucket_id", value: LIVE },
      { op: "in", column: "status_category", value: ["todo", "in_progress"] },
    ]));
    // The buckets are read once (the list used to read them twice).
    expect(requests.filter((r) => r.table === "buckets" && !r.filters.some((f) => f.column === "archived_at")))
      .toHaveLength(1);
  });
});

describe("the context keeps the old rules", () => {
  it("a blocker blocks only while it's open, live and seen; a backlog one still blocks", async () => {
    const { tables, hidden, ctx } = setup(10);
    const blocked = async () => (await call("tasks_get", { task_id: id(1) }, ctx())).blocked;
    expect(await blocked()).toBe(true);
    Object.assign(tables.tasks![4]!, { status_category: "backlog" });
    expect(await blocked()).toBe(true);
    Object.assign(tables.tasks![4]!, { status: "done", status_category: "done" });
    expect(await blocked()).toBe(false);
    Object.assign(tables.tasks![4]!, { status: "todo", status_category: "todo", bucket_id: ARCHIVED });
    expect(await blocked()).toBe(false);
    Object.assign(tables.tasks![4]!, { bucket_id: LIVE });
    hidden.add(id(5));
    expect(await blocked()).toBe(false);
  });

  it("a task in an archived project isn't blocked or queued, and its tags still show", async () => {
    const { tables, ctx } = setup(10);
    Object.assign(tables.tasks![0]!, { bucket_id: ARCHIVED });
    tables.task_queue!.push({ id: "q1", workspace_id: WS, user_id: ME, task_id: id(1), position: "a" });
    tables.tag_links!.push({ id: "l1", workspace_id: WS, tag_id: "tag-1", entity_type: "task", entity_id: id(1) });
    const got = await call("tasks_get", { task_id: id(1) }, ctx());
    expect(got.blocked).toBe(false);
    expect(got.queued_by_me).toBeUndefined();
    expect(got.tags).toEqual(["board"]);
    expect(got.subtask_count).toBe(2);
  });

  it("a write that hands the task on answers with its handle and id only", async () => {
    const { hidden, ctx } = setup(10);
    const c = ctx();
    (c.db as unknown as { rpc: (fn: string, a: Row) => Promise<unknown> }).rpc = ((rpc) =>
      async (fn: string, a: Row) => {
        if (fn === "tasks_op_assign") {
          hidden.add(a.p_task_id as string);
          return { data: { ...task(6), assignee_id: null }, error: null };
        }
        return rpc(fn, a);
      })((c.db as unknown as { rpc: (fn: string, a: Row) => Promise<unknown> }).rpc);
    const out = await call("tasks_assign", { task_id: "MOD-6", assignee_id: null }, c);
    expect(out).toEqual({ handle: "MOD-6", id: id(6), note: "Handed on: it's no longer in your view." });
  });
});

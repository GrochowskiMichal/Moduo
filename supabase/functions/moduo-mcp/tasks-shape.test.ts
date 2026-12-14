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
import { visibleTasksOnce } from "./tasks-helpers.ts";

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
/** The most ids any one request named in an `in.(…)` list. */
const widestIn = (requests: Request[]) =>
  Math.max(0, ...requests.flatMap((r) => r.filters.filter((f) => f.op === "in").map((f) => (f.value as unknown[]).length)));

/** The context's db with some RPCs answered by `over` (the rest as before). */
function overRpc(c: ToolContext, over: (fn: string, a: Row) => unknown | undefined) {
  const db = c.db as unknown as { rpc: (fn: string, a: Row) => Promise<unknown> };
  const rpc = db.rpc;
  db.rpc = async (fn, a) => {
    const answer = over(fn, a);
    return answer === undefined ? rpc(fn, a) : answer;
  };
}

describe("one task's tools read that task's context, not the workspace", () => {
  it("tasks_set_status on a 2,500-task workspace: no read of every task, no visible-id download", async () => {
    const { requests, ctx } = setup();
    const out = await call("tasks_set_status", { task_id: "MOD-1", status: "done" }, ctx());
    expect(out.also_finished).toBe(2); // subtasks 2 and 3; 4 is hidden
    expect(wholeTaskReads(requests)).toEqual([]);
    expect(requests.some((r) => r.rpc === "share_visible_ids")).toBe(false);
    // A ceiling, today's count: a harmless extra read fits, a return to
    // reading the workspace doesn't. The handle
    // (2), the row and its gate (2), the op, the subtasks and the archived
    // projects (2), the open subtasks' gates (3), two finishes (at once), then
    // the answer's context: the row, its gate, tags, edges, subtasks, queue,
    // members (7), and the blocker's row with its and the subtasks' gates (5).
    expect(requests.length).toBeLessThanOrEqual(24);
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
    // At most today's count: the row and its gate (2), the handle key (the context's), the
    // context (tags, both edges, subtasks, queue, archived projects, members:
    // 7) and its second wave (the blocker's row, its and the subtasks' gates:
    // 5), and tasks_get's own reads (5: trail, sessions, reminders, waits,
    // agent sessions).
    expect(requests.length).toBeLessThanOrEqual(20);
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

describe("big reads stay in requests of at most 100 ids", () => {
  it("tasks_drift over 320 drifted tasks: same answer, no request names more than 100 ids", async () => {
    const { tables, requests, ctx } = setup(400);
    tables.tasks!.forEach((t, i) => {
      if (i < 320) t.scheduled_at = `2020-01-01T${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00Z`;
    });
    tables.task_relations!.push({ id: "rel-2", workspace_id: WS, blocker_task_id: id(399), blocked_task_id: id(305) });
    tables.tag_links!.push({ id: "l1", workspace_id: WS, tag_id: "tag-1", entity_type: "task", entity_id: id(310) });
    const drifted = await call("tasks_drift", {}, ctx());
    expect(drifted.map((t: Row) => t.id)).toEqual(
      Array.from({ length: 320 }, (_, i) => id(i + 1)).filter((x) => x !== id(4)),
    );
    expect(drifted.find((t: Row) => t.id === id(305)).blocked).toBe(true);
    expect(drifted.find((t: Row) => t.id === id(310)).tags).toEqual(["board"]);
    expect(drifted.find((t: Row) => t.id === id(1)).subtask_count).toBe(2);
    expect(widestIn(requests)).toBeLessThanOrEqual(100);
  });

  it("a 200-row tasks_list page: same answer, no request names more than 100 ids", async () => {
    const { tables, requests, ctx } = setup(300);
    tables.task_queue!.push({ id: "q1", workspace_id: WS, user_id: ME, task_id: id(150), position: "a" });
    tables.tag_links!.push({ id: "l1", workspace_id: WS, tag_id: "tag-1", entity_type: "task", entity_id: id(190) });
    for (const t of tables.tasks!) t.section_id = `s-${t.number}`;
    const page = await call("tasks_list", { limit: 200, fields: "summary" }, ctx());
    expect(page.map((t: Row) => t.handle)).toEqual(
      Array.from({ length: 201 }, (_, i) => `MOD-${i + 1}`).filter((h) => h !== "MOD-4"),
    );
    expect(page.find((t: Row) => t.handle === "MOD-150").queued_by_me).toBe(true);
    expect(page.find((t: Row) => t.handle === "MOD-190").tags).toEqual(["board"]);
    expect(widestIn(requests)).toBeLessThanOrEqual(100);
  });
});

describe("a completion day no calendar has reads as text, as it always did", () => {
  const closed = (tables: Record<string, Row[]>) => {
    Object.assign(tables.tasks![5]!, { status: "done", status_category: "done", completed_at: "2026-02-28T10:00:00Z" });
    Object.assign(tables.tasks![6]!, { status: "done", status_category: "done", completed_at: "2026-03-01T10:00:00Z" });
  };
  it("completed_from 2026-02-31 keeps what sorts after it", async () => {
    const { tables, requests, ctx } = setup(10);
    closed(tables);
    const listed = await call("tasks_list", { completed_from: "2026-02-31" }, ctx());
    expect(listed.map((t: Row) => t.handle)).toEqual(["MOD-7"]);
    expect(requests.some((r) => r.filters.some((f) => f.column === "completed_at"))).toBe(false);
  });
  it("completed_to 2026-13-45 keeps every finished task, and doesn't throw", async () => {
    const { tables, ctx } = setup(10);
    closed(tables);
    const listed = await call("tasks_list", { completed_to: "2026-13-45" }, ctx());
    expect(listed.map((t: Row) => t.handle)).toEqual(["MOD-6", "MOD-7"]);
  });
});

describe("visibility is read again after a write", () => {
  it("finishing subtasks that hand the parent on answers 'Handed on', even with the visible set read", async () => {
    const { tables, hidden, ctx } = setup(40);
    // 20 open subtasks: past 16, so the cascade reads the whole visible set.
    for (let n = 21; n <= 38; n++) tables.tasks![n - 1]!.parent_id = id(1);
    const c = ctx();
    overRpc(c, (fn, a) => {
      if (fn !== "tasks_op_set_status" || a.p_task_id === id(1)) return undefined;
      hidden.add(id(1)); // finishing a subtask hands the parent over
      return { data: { ...task(2), status: "done", status_category: "done" }, error: null };
    });
    const out = await call("tasks_set_status", { task_id: id(1), status: "done" }, c);
    expect(out).toEqual({ handle: "MOD-1", id: id(1), note: "Handed on: it's no longer in your view.", also_finished: 20 });
  });

  it("a subtask the parent's write handed on is never asked for, even with the visible set read before", async () => {
    const { hidden, ctx } = setup(10);
    const c = ctx();
    await visibleTasksOnce(c); // read before the write, as a read tool would
    const asked: unknown[] = [];
    overRpc(c, (fn, a) => {
      if (fn !== "tasks_op_set_status") return undefined;
      asked.push(a.p_task_id);
      if (a.p_task_id === id(1)) hidden.add(id(2)); // the parent's write hands subtask 2 over
      return { data: { ...task(1), id: a.p_task_id, status: "done", status_category: "done" }, error: null };
    });
    const out = await call("tasks_set_status", { task_id: id(1), status: "done" }, c);
    expect(asked).toEqual([id(1), id(3)]);
    expect(out.also_finished).toBe(1);
  });
});

describe("another workspace's rows never count", () => {
  it("its subtasks, edges, tag links and queue rows stay out of the answer", async () => {
    const { tables, ctx } = setup(10);
    const OTHER = "99999999-9999-4999-8999-999999999999";
    tables.tasks!.push(task(11, { workspace_id: OTHER, parent_id: id(1) }));
    tables.task_relations!.push({ id: "rel-x", workspace_id: OTHER, blocker_task_id: id(6), blocked_task_id: id(7) });
    tables.tag_links!.push({ id: "l-x", workspace_id: OTHER, tag_id: "tag-1", entity_type: "task", entity_id: id(1) });
    tables.task_queue!.push({ id: "q-x", workspace_id: OTHER, user_id: ME, task_id: id(7), position: "a" });
    const got = await call("tasks_get", { task_id: id(1) }, ctx());
    expect(got.subtask_count).toBe(2);
    expect(got.subtasks.map((t: Row) => t.id)).toEqual([id(2), id(3)]);
    expect(got.tags).toBeUndefined();
    const seventh = await call("tasks_get", { task_id: id(7) }, ctx());
    expect(seventh.blocked).toBe(false);
    expect(seventh.queued_by_me).toBeUndefined();
    expect((await call("tasks_queue", {}, ctx())).queue).toEqual([]);
  });
});

// DP-3 (specs/data-plane.md AC6): the web runtime's sync_pull. A catch-up or a
// first-load phase is one `sync_pull` call for every lane; a lane cut at its
// page reads on by key in a later call of its own; each lane answers exactly
// what its per-table read (`syncRead`) answers: rows mapped, deletes as ids,
// tombstones, the cursor and the cut at its cap. No fallback to the per-table
// reads when the function is missing: the migration ships first.
// Runs the real runtime over a recording stand-in for the Supabase client.

import { beforeEach, describe, expect, it, rs } from "@rstest/core";

type Call = {
  kind: "rpc" | "from";
  name: string;
  args?: any;
  chain: Array<[string, unknown[]]>;
};
type Answer = { data: unknown; error: unknown };
const recorded = rs.hoisted(() => ({
  calls: [] as Call[],
  answers: {} as Record<string, Answer | ((call: Call) => Answer)>,
}));

rs.mock("@supabase/supabase-js", () => {
  const chain = (call: Call): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            const a = recorded.answers[call.name];
            const result = (typeof a === "function" ? a(call) : a) ?? { data: [], error: null };
            return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
              Promise.resolve({ count: 0, ...result }).then(resolve, reject);
          }
          return (...args: unknown[]) => {
            call.chain.push([String(prop), args]);
            return chain(call);
          };
        },
      },
    );
  const noop = () => ({ data: { subscription: { unsubscribe() {} } } });
  const client = new Proxy(
    {
      from: (name: string) => {
        const call: Call = { kind: "from", name, chain: [] };
        recorded.calls.push(call);
        return chain(call);
      },
      rpc: (name: string, args: unknown) => {
        const call: Call = { kind: "rpc", name, args, chain: [] };
        recorded.calls.push(call);
        return chain(call);
      },
      auth: new Proxy({ onAuthStateChange: noop }, { get: (t, p) => (t as never)[p] ?? noop }),
    },
    { get: (t, p) => (t as never)[p] ?? noop },
  );
  return { createClient: () => client };
});

import { DbError } from "./runtime.db";
import { webTasks } from "./runtime.web.tasks";

const WS = "00000000-0000-4000-8000-0000000000a1";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stamp = (minute: number) =>
  `2026-12-13T10:${String(minute).padStart(2, "0")}:00.000001+00:00`;
const SINCE = stamp(0);

const bucket = (n: number, minute = 1, deleted = false) => ({
  id: uuid(n),
  workspace_id: WS,
  owner_id: uuid(999),
  name: `Project ${n}`,
  created_at: stamp(0),
  updated_at: stamp(minute),
  deleted_at: deleted ? stamp(minute) : null,
});
const queueRow = (n: number, minute: number) => ({
  id: uuid(n),
  workspace_id: WS,
  user_id: uuid(999),
  task_id: uuid(500 + n),
  position: `a${n}`,
  queued_at: stamp(0),
  updated_at: stamp(minute),
});
const grave = (n: number, minute: number) => ({ row_id: uuid(n), deleted_at: stamp(minute) });

type LaneIn = {
  lane: string;
  since: string | null;
  part?: string | null;
  after?: { stamp: string | null; id: string } | null;
  limit: number;
  tombstones_after?: { stamp: string; id: string } | null;
  tombstones_limit?: number;
};
type LaneOut = {
  lane: string;
  rows: unknown[];
  more: boolean;
  tombstones?: unknown[];
  tombstones_more?: boolean;
};

const pulls = () => recorded.calls.filter((c) => c.kind === "rpc" && c.name === "sync_pull");
const lanesOf = (call: Call) => call.args.p_lanes as LaneIn[];
/** Answer each lane of each pull with `answer`. */
const answerPulls = (answer: (lane: LaneIn, call: Call) => Omit<LaneOut, "lane">) => {
  recorded.answers.sync_pull = (call) => ({
    data: lanesOf(call).map((lane) => ({ lane: lane.lane, ...answer(lane, call) })),
    error: null,
  });
};

beforeEach(() => {
  recorded.calls = [];
  recorded.answers = {};
});

describe("syncPull (DP-3)", () => {
  it("every lane in one sync_pull call, and no per-table read", async () => {
    answerPulls((lane) =>
      lane.lane === "buckets"
        ? { rows: [bucket(1), bucket(2, 3, true)], more: false }
        : {
            rows: [queueRow(10, 2)],
            more: false,
            tombstones: [grave(11, 4)],
            tombstones_more: false,
          },
    );
    const out = await webTasks.syncPull!({
      workspaceId: WS,
      lanes: [
        { table: "buckets", since: SINCE },
        { table: "queue", since: SINCE },
      ],
    });

    expect(pulls()).toHaveLength(1);
    expect(recorded.calls.filter((c) => c.kind === "from")).toHaveLength(0);
    const call = pulls()[0]!;
    expect(call.args.p_workspace_id).toBe(WS);
    expect(lanesOf(call).map((l) => [l.lane, l.since])).toEqual([
      ["buckets", SINCE],
      ["queue", SINCE],
    ]);
    expect(lanesOf(call).every((l) => l.limit > 0 && l.limit <= 5000)).toBe(true);

    // One answer per lane, in the order asked, shaped as syncRead's.
    expect(out).toHaveLength(2);
    const [buckets, queue] = out as any[];
    expect(buckets.rows.map((b: any) => b.id)).toEqual([uuid(1)]);
    expect(buckets.deleted).toEqual([uuid(2)]);
    expect(buckets.maxUpdatedAt).toBe(stamp(3));
    expect(buckets.truncated).toBeNull();
    expect(queue.rows.map((q: any) => q.id)).toEqual([uuid(10)]);
    expect(queue.rows[0].taskId).toBe(uuid(510));
    expect(queue.deleted).toEqual([uuid(11)]);
    expect(queue.maxUpdatedAt).toBe(stamp(4));
  });

  it("the tasks lane carries its first-load part", async () => {
    answerPulls(() => ({ rows: [], more: false }));
    await webTasks.syncPull!({
      workspaceId: WS,
      lanes: [
        { table: "tasks", since: null, part: "open" },
        { table: "buckets", since: null },
      ],
    });
    const lanes = lanesOf(pulls()[0]!);
    expect(lanes[0]).toMatchObject({ lane: "tasks", since: null, part: "open" });
    expect(lanes[1]!.part ?? null).toBeNull();
  });

  it("a lane cut at its page reads on by id (a first load), alone", async () => {
    const all = [1, 2, 3, 4, 5].map((n) => bucket(n));
    answerPulls((lane) => {
      if (lane.lane !== "buckets") return { rows: [], more: false };
      const from = lane.after ? all.findIndex((b) => b.id === lane.after!.id) + 1 : 0;
      const rows = all.slice(from, from + Math.min(lane.limit, 2));
      return { rows, more: from + rows.length < all.length };
    });
    const [buckets, statuses] = (await webTasks.syncPull!({
      workspaceId: WS,
      lanes: [
        { table: "buckets", since: null },
        { table: "statuses", since: null },
      ],
    })) as any[];

    expect(buckets.rows.map((b: any) => b.id)).toEqual(all.map((b) => b.id));
    expect(buckets.truncated).toBeNull();
    expect(statuses.rows).toEqual([]);
    const calls = pulls();
    expect(calls).toHaveLength(3);
    // The later calls ask only for the lane with more, after the last id read.
    expect(lanesOf(calls[1]!).map((l) => l.lane)).toEqual(["buckets"]);
    expect(lanesOf(calls[1]!)[0]!.after?.id).toBe(uuid(2));
    expect(lanesOf(calls[2]!)[0]!.after?.id).toBe(uuid(4));
  });

  it("a delta lane reads on by (stamp, id)", async () => {
    const all = [bucket(1, 5), bucket(2, 5), bucket(3, 6)];
    answerPulls((lane) => {
      const from = lane.after ? all.findIndex((b) => b.id === lane.after!.id) + 1 : 0;
      const rows = all.slice(from, from + Math.min(lane.limit, 2));
      return { rows, more: from + rows.length < all.length };
    });
    const [buckets] = (await webTasks.syncPull!({
      workspaceId: WS,
      lanes: [{ table: "buckets", since: SINCE }],
    })) as any[];
    expect(buckets.rows.map((b: any) => b.id)).toEqual(all.map((b) => b.id));
    expect(buckets.maxUpdatedAt).toBe(stamp(6));
    expect(lanesOf(pulls()[1]!)[0]!.after).toEqual({ stamp: stamp(5), id: uuid(2) });
  });

  it("a lane past its cap stops there and says it was cut", async () => {
    // 600 projects on the server; the buckets lane holds 500 (READ_CAPS.buckets).
    const all = Array.from({ length: 600 }, (_, i) => bucket(i + 1));
    answerPulls((lane) => {
      const from = lane.after ? all.findIndex((b) => b.id === lane.after!.id) + 1 : 0;
      const rows = all.slice(from, from + lane.limit);
      return { rows, more: from + rows.length < all.length };
    });
    const [buckets] = (await webTasks.syncPull!({
      workspaceId: WS,
      lanes: [{ table: "buckets", since: null }],
    })) as any[];
    expect(buckets.rows).toHaveLength(500);
    expect(buckets.truncated).toEqual({ scope: "buckets", shown: 500, total: null });
    // Never past the cap: no read beyond it.
    const asked = pulls().reduce((n, c) => n + lanesOf(c)[0]!.limit, 0);
    expect(asked).toBeLessThanOrEqual(500);
  });

  it("tombstones page on their own key; a live row wins over its tombstone; the cursor holds at a cut", async () => {
    let calls = 0;
    answerPulls((lane) => {
      calls += 1;
      if (calls === 1) {
        return {
          rows: [queueRow(1, 2), queueRow(3, 9)],
          more: false,
          tombstones: [grave(2, 3)],
          tombstones_more: true,
        };
      }
      expect(lane.tombstones_after).toEqual({ stamp: stamp(3), id: uuid(2) });
      return {
        rows: [],
        more: false,
        tombstones: [grave(3, 4), grave(4, 5)],
        tombstones_more: false,
      };
    });
    const [queue] = (await webTasks.syncPull!({
      workspaceId: WS,
      lanes: [{ table: "queue", since: SINCE }],
    })) as any[];
    expect(queue.rows.map((q: any) => q.id)).toEqual([uuid(1), uuid(3)]);
    expect(queue.deleted).toEqual([uuid(2), uuid(4)]);
    expect(queue.maxUpdatedAt).toBe(stamp(9));
    expect(calls).toBe(2);
  });

  it("a refused pull throws, and nothing falls back to the per-table reads", async () => {
    recorded.answers.sync_pull = {
      data: null,
      error: {
        code: "PGRST202",
        message: "Could not find the function public.sync_pull in the schema cache",
      },
    };
    await expect(
      webTasks.syncPull!({ workspaceId: WS, lanes: [{ table: "tasks", since: null }] }),
    ).rejects.toBeInstanceOf(DbError);
    expect(recorded.calls.filter((c) => c.kind === "from")).toHaveLength(0);
  });
});

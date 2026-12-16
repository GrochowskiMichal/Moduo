import { describe, expect, it, rs } from "@rstest/core";

import type { TasksLiveEvent } from "./realtime";

// TV-D5 (D5-3, socket side): one shared link per workspace and person, a
// resync on every rejoin after the first, and one per return to the window.
// DP-6: the rows no longer come over Postgres Changes; the workspace's private
// hint topic `ws:<id>` says which lanes changed, and the store pulls them. The
// grant feed keeps its own channel until DP-8.

type Handler = (payload: unknown) => void;
const h = rs.hoisted(() => ({
  channels: [] as {
    topic: string;
    opts: unknown;
    binds: { kind: string; filter: Record<string, unknown>; fn: (payload: unknown) => void }[];
    status: ((s: string) => void) | null;
    removed: boolean;
  }[],
}));

rs.mock("@/lib/runtime.web.client", () => ({
  supabaseClient: {
    channel: (topic: string, opts?: unknown) => {
      const ch = {
        topic,
        opts,
        binds: [] as { kind: string; filter: Record<string, unknown>; fn: Handler }[],
        status: null as ((s: string) => void) | null,
        removed: false,
      };
      h.channels.push(ch);
      const api = {
        on: (kind: string, filter: Record<string, unknown>, fn: Handler) => {
          ch.binds.push({ kind, filter, fn });
          return api;
        },
        subscribe: (cb?: (s: string) => void) => {
          ch.status = cb ?? null;
          return api;
        },
        __ch: ch,
      };
      return api;
    },
    removeChannel: (api: { __ch: { removed: boolean } }) => {
      api.__ch.removed = true;
      return Promise.resolve("ok");
    },
  },
}));

const { listenTasksLive } = await import("./realtime");

const opened = (from: number) => h.channels.slice(from);
const hintsOf = (from: number, ws: string) => opened(from).find((c) => c.topic === `ws:${ws}`)!;

describe("listenTasksLive", () => {
  it("listens to the workspace's hint topic and the grant feed, and closes with the last listener", () => {
    const a: TasksLiveEvent[] = [];
    const b: TasksLiveEvent[] = [];
    const from = h.channels.length;
    const stopA = listenTasksLive("ws-1", "me", (e) => a.push(e));
    const stopB = listenTasksLive("ws-1", "me", (e) => b.push(e));
    expect(opened(from).map((c) => c.topic)).toEqual(["ws:ws-1", "tasks-access:ws-1:me"]);
    const hints = hintsOf(from, "ws-1");
    expect(hints.opts).toMatchObject({ config: { private: true } });
    // Nothing on the Tasks tables comes over Postgres Changes any more.
    const tables = opened(from).flatMap((c) =>
      c.binds.filter((x) => x.kind === "postgres_changes").map((x) => x.filter.table),
    );
    expect(tables).toEqual(["access_changes"]);
    expect(opened(from)[1]!.binds[0]!.filter).toMatchObject({ filter: "workspace_id=eq.ws-1" });

    // A hint: the lanes, as they came.
    for (const x of hints.binds) {
      if (x.kind === "broadcast") x.fn({ event: "changed", payload: { lanes: ["tasks", "tags"] } });
    }
    expect(a).toEqual([{ type: "hint", lanes: ["tasks", "tags"] }]);
    expect(b).toEqual(a);

    // A grant feed row says who sees what changed.
    opened(from)[1]!.binds[0]!.fn({
      eventType: "INSERT",
      new: {
        id: 7,
        resource_type: "task",
        resource_id: "t9",
        changed_at: "2026-10-11T10:01:00+00:00",
      },
    });
    expect(a.at(-1)).toEqual({
      type: "access",
      change: {
        id: "7",
        resourceType: "task",
        resourceId: "t9",
        changedAt: "2026-10-11T10:01:00+00:00",
      },
    });

    stopA();
    expect(hints.removed).toBe(false);
    stopB();
    stopB();
    expect(opened(from).every((c) => c.removed)).toBe(true);
    // A fresh listener opens fresh channels.
    const stopC = listenTasksLive("ws-1", "me", () => {});
    expect(opened(from)).toHaveLength(4);
    stopC();
  });

  it("asks for a refetch on rejoin (not the first join), on return and on reconnect", () => {
    const got: [TasksLiveEvent, string | undefined][] = [];
    const from = h.channels.length;
    const stop = listenTasksLive("ws-2", "me", (e, via) => got.push([e, via]));
    const ch = hintsOf(from, "ws-2");
    ch.status!("SUBSCRIBED");
    expect(got).toEqual([]);
    ch.status!("CHANNEL_ERROR");
    ch.status!("SUBSCRIBED");
    expect(got).toEqual([[{ type: "resync", reason: "reconnect" }, "rejoin"]]);

    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
    expect(got.slice(1).map(([e]) => e)).toEqual([
      { type: "resync", reason: "return" },
      { type: "resync", reason: "reconnect" },
    ]);

    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(got).toHaveLength(3);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(got.at(-1)![0]).toEqual({ type: "resync", reason: "return" });

    stop();
    window.dispatchEvent(new Event("focus"));
    expect(got).toHaveLength(4);
  });
});

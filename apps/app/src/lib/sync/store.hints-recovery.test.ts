// DP-6: a lane hint that lands while the store is behind (a catch-up failed)
// reads everything. A pull of only its lanes would clear the failure, and with
// it the retry that was going to read the other lanes.

import { beforeEach, describe, expect, it, rs } from "@rstest/core";

import type { Task } from "../../features/tasks/model";
import type { TasksLiveEvent } from "../../features/tasks/realtime";

const live = rs.hoisted(() => ({ listener: null as null | ((e: TasksLiveEvent) => void) }));
rs.mock("../../features/tasks/realtime", () => ({
  listenTasksLive: (_ws: string, _me: string, fn: (e: TasksLiveEvent) => void) => {
    live.listener = fn;
    return () => {
      live.listener = null;
    };
  },
}));
rs.mock("sonner", () => ({ toast: Object.assign(() => {}, { error: () => {} }) }));

import { at, fakeServer, makeStore, settled, task } from "./store.fake.spec";
import { SYNC_TABLES } from "./sync-tables";

type Server = ReturnType<typeof fakeServer>;
const failures: [string, (s: Server) => void, (s: Server) => void][] = [
  ["the server refused", (s) => s.refuseReads("boom"), (s) => s.refuseReads(null)],
  ["the network dropped", (s) => s.goOffline(), (s) => s.goOnline()],
];

beforeEach(() => {
  live.listener = null;
});

describe("a hint while the store is behind (DP-6)", () => {
  it.each(failures)("reads every lane when %s", async (_why, fail, recover) => {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    const { store, release } = makeStore(server);
    await settled(store);

    // Two lanes change; the catch-up that would have read both fails.
    const rows = server.tables.tasks as Task[];
    rows[0] = { ...rows[0]!, title: "a renamed", updatedAt: at(10) };
    rows.push(task("b", { updatedAt: at(10) }));
    fail(server);
    await store.syncNow();
    await settled(store);
    recover(server);
    server.syncPull.mockClear();

    // The hint names another lane than the one that was missed.
    live.listener?.({ type: "hint", lanes: ["tags"] });
    await settled(store);

    const lanes = server.syncPull.mock.calls.flatMap(([input]) => input.lanes.map((l) => l.table));
    expect([...lanes].sort()).toEqual(SYNC_TABLES.map((t) => t.name).sort());
    const tasks = store.getSnapshot().bundle.tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual(["a", "b"]);
    expect(tasks.find((t) => t.id === "a")?.title).toBe("a renamed");

    // Caught up: the next hint reads only its lane again.
    server.syncPull.mockClear();
    await new Promise((r) => setTimeout(r, 1_050));
    live.listener?.({ type: "hint", lanes: ["tags"] });
    await settled(store);
    expect(server.syncPull.mock.calls.map(([i]) => i.lanes.map((l) => l.table))).toEqual([
      ["tags"],
    ]);
    release();
    store.dispose();
  });
});

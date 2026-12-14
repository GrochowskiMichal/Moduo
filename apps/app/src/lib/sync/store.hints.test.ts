// DP-6 (specs/data-plane.md AC11): a lane hint pulls the lanes it names, and
// only those, through one sync_pull; a project hint brings areas along (an
// area shows while one of its projects does); lanes this store doesn't hold
// (chat's, later) pull nothing.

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

const hint = (lanes: string[]) => live.listener?.({ type: "hint", lanes });

beforeEach(() => {
  live.listener = null;
});

describe("lane hints (DP-6)", () => {
  it("a hint pulls only the lanes it names, in one sync_pull", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a"), task("b")];
    const { store, release } = makeStore(server);
    await settled(store);

    const rows = server.tables.tasks as Task[];
    rows[0] = { ...rows[0]!, title: "a renamed", updatedAt: at(10) };
    server.syncPull.mockClear();
    hint(["tasks"]);
    await settled(store);

    expect(server.syncPull).toHaveBeenCalledTimes(1);
    const lanes = server.syncPull.mock.calls[0]![0].lanes;
    expect(lanes.map((l) => l.table)).toEqual(["tasks"]);
    expect(lanes[0]!.since).not.toBeNull();
    expect(store.getSnapshot().bundle.tasks.find((t) => t.id === "a")?.title).toBe("a renamed");
    release();
    store.dispose();
  });

  it("a project hint pulls areas too", async () => {
    const server = fakeServer();
    const { store, release } = makeStore(server);
    await settled(store);
    server.syncPull.mockClear();
    hint(["buckets"]);
    await settled(store);
    expect(server.syncPull).toHaveBeenCalledTimes(1);
    expect(server.syncPull.mock.calls[0]![0].lanes.map((l) => l.table).sort()).toEqual([
      "areas",
      "buckets",
    ]);
    release();
    store.dispose();
  });

  it("lanes the store doesn't hold pull nothing", async () => {
    const server = fakeServer();
    const { store, release } = makeStore(server);
    await settled(store);
    server.syncPull.mockClear();
    hint(["chatMessages", "notices"]);
    await settled(store);
    expect(server.syncPull).not.toHaveBeenCalled();
    release();
    store.dispose();
  });

  it("a hint before the first load has finished is read by a read after it", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    const { store, release } = makeStore(server);
    hint(["tasks"]);
    await settled(store);
    const rows = server.tables.tasks as Task[];
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(rows.map((t) => t.id));
    release();
    store.dispose();
  });
});

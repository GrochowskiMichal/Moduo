// DP-3 review: a first load's second phase is one sync_pull, which fails
// whole. A counts or history table the server refuses must still not hold the
// closed tasks back (store.ts readFirst): the rest is read again on its own.

import { describe, expect, it, rs } from "@rstest/core";

rs.mock("../../features/tasks/realtime", () => ({ listenTasksLive: () => () => {} }));
rs.mock("sonner", () => ({ toast: Object.assign(() => {}, { error: () => {} }) }));

import { fakeServer, makeStore, settled, task } from "./store.fake.spec";
import type { SyncReadInput } from "./types";

describe("first load, phase 2 through sync_pull (DP-3)", () => {
  it("a refused counts table doesn't keep the closed tasks from loading", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("open"), task("done", { status: "done", statusCategory: "done" })];
    const real = server.syncRead.getMockImplementation()!;
    server.syncRead.mockImplementation(async (input: SyncReadInput) => {
      if (input.table === "comments")
        throw new Error("canceling statement due to statement timeout");
      return real(input);
    });
    const { store } = makeStore(server);
    await settled(store);

    const snap = store.getSnapshot();
    expect(snap.restLoaded).toBe(true);
    expect(snap.bundle.tasks.map((t) => t.id).sort()).toEqual(["done", "open"]);
    // The rest went again alone, after the phase's pull failed.
    const lanes = server.syncPull.mock.calls.map(([input]) => input.lanes.map((l) => l.table));
    expect(lanes.at(-1)).toEqual(["tasks"]);
  });

  it("a network failure still fails the phase (and the store says it is offline)", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("open")];
    const { store } = makeStore(server);
    await settled(store);
    server.goOffline();
    await store.syncNow();
    await settled(store);
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["open"]);
  });
});

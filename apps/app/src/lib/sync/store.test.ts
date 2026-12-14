// The shared store (TV-D11a, AC12.2 + AC12.8): it opens from the device copy
// and then reads only what changed, a Realtime echo of your own pending write
// never flicks it back, a refused write rolls back that one field without a
// reload, and offline captures and check-offs are sent in order once, each
// under its own id. TV-D11b: the queue, tag links and relations delta through
// tombstones (whole on an older database), the grant feed shows and hides
// what sharing changed at once, and the server's search fills the copy.

import { beforeEach, describe, expect, it, rs } from "@rstest/core";

import type { LiveChange } from "../../features/tasks/live";
import type { Task, TaskQueueEntry } from "../../features/tasks/model";
import type { TasksLiveEvent } from "../../features/tasks/realtime";

// The socket is faked: the store gets the listener here.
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

import { DbError } from "../runtime.db";
import type { ModuoRuntime } from "../runtime.types";
import { cacheKey, memoryCache } from "./cache";
import {
  attachSyncUser,
  keepWorkspaceCopies,
  setStoreOptionsForTests,
  stampMinus,
  SYNC_TABLES,
  waitingSyncCount,
  wipeSyncCopies,
  WorkspaceStore,
  workspaceStore,
} from "./store";
import {
  at,
  fakeServer,
  makeStore,
  ME,
  type ServerRow,
  settled,
  task,
  tick,
  WS,
} from "./store.fake.spec";
import type { AccessChange, SyncReadInput, SyncTableName } from "./types";

const titleOf = (store: WorkspaceStore, id: string) =>
  store.getSnapshot().bundle.tasks.find((t) => t.id === id)?.title;

const emit = (change: LiveChange) => live.listener?.({ type: "change", change });

beforeEach(() => {
  live.listener = null;
});

describe("stampMinus", () => {
  it("moves a server stamp back, keeping its microseconds", () => {
    expect(stampMinus("2026-10-11T10:05:00.123456+00:00", 5 * 60_000)).toBe(
      "2026-10-11T10:00:00.123456+00:00",
    );
  });
});

describe("delta sync (AC12.2)", () => {
  it("a first load reads open tasks, shows them, then the rest", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("open"), task("done", { status: "done", statusCategory: "done" })];
    const { store } = makeStore(server);
    await settled(store);
    const taskReads = server.reads.filter((r) => r.table === "tasks");
    expect(taskReads.map((r) => r.part)).toEqual(["open", "rest"]);
    expect(
      store
        .getSnapshot()
        .bundle.tasks.map((t) => t.id)
        .sort(),
    ).toEqual(["done", "open"]);
    expect(store.getSnapshot().restLoaded).toBe(true);
  });

  it("opens from the device copy, then fetches only rows changed since its cursor", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a"), task("b")];
    const first = makeStore(server);
    await settled(first.store);
    first.store.persistNow();
    await first.store.whenPersisted();
    first.release();
    first.store.dispose();
    expect(first.cache.records.has(cacheKey(ME, WS))).toBe(true);

    // Meanwhile on the server: b renamed, c added, a deleted.
    const rows = server.tables.tasks as Task[];
    rows[1] = { ...rows[1]!, title: "b renamed", updatedAt: at(10) };
    rows.push(task("c", { updatedAt: at(11) }));
    rows[0] = { ...rows[0]!, deletedAt: at(12), updatedAt: at(12) };
    server.reads.length = 0;

    let release = () => {};
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache: first.cache,
      timing: { persistMs: 0, throttleMs: 0 },
    });
    // Before the server answers, the copy is on screen.
    const reading = new Promise<void>((resolve) => {
      const stop = store.subscribe(() => {
        if (store.getSnapshot().fromCache) {
          expect(titleOf(store, "b")).toBe("b");
          stop();
          resolve();
        }
      });
    });
    release = store.acquire();
    await reading;
    await settled(store);

    const taskRead = server.reads.find((r) => r.table === "tasks");
    // Only what changed since the cursor (a few minutes early, for late commits).
    expect(taskRead?.since).toBe(stampMinus(at(1), 5 * 60_000));
    expect(taskRead?.part).toBeUndefined();
    const snap = store.getSnapshot();
    expect(snap.fromCache).toBe(false);
    expect(snap.bundle.tasks.map((t) => t.id).sort()).toEqual(["b", "c"]);
    expect(titleOf(store, "b")).toBe("b renamed");
    release();
  });

  it("opening from the device copy, the first delta drops rows whose access was taken away", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a"), task("hidden")];
    const first = makeStore(server);
    await settled(first.store);
    first.store.persistNow();
    await first.store.whenPersisted();
    first.release();
    first.store.dispose();
    // Meanwhile the project went private: the row is gone from every read,
    // never "deleted", so no delta reports it.
    server.tables.tasks = [task("a")];
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache: first.cache,
      timing: { persistMs: 0, throttleMs: 0 },
    });
    const release = store.acquire();
    await settled(store);
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["a"]);
    release();
  });

  it("a live change lands only when the server stamped it later", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);
    emit({ table: "tasks", kind: "upsert", row: task("a", { title: "older", updatedAt: at(4) }) });
    expect(titleOf(store, "a")).toBe("a");
    emit({ table: "tasks", kind: "upsert", row: task("a", { title: "newer", updatedAt: at(6) }) });
    expect(titleOf(store, "a")).toBe("newer");
  });
});

describe("echo skip (AC12.2)", () => {
  it("your own pending write is skipped on echo; a teammate's other field lands", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);

    const write = store.begin([{ table: "tasks", patch: { id: "a", fields: { title: "Mine" } } }]);
    // The echo of an earlier save, then a teammate's priority, both newer.
    emit({ table: "tasks", kind: "upsert", row: task("a", { title: "a", updatedAt: at(6) }) });
    emit({
      table: "tasks",
      kind: "upsert",
      row: task("a", { title: "a", priority: "high", updatedAt: at(7) }),
    });
    const shown = store.getSnapshot().bundle.tasks.find((t) => t.id === "a");
    expect(shown?.title).toBe("Mine");
    expect(shown?.priority).toBe("high");

    // The answer is the row now; its own late echo changes nothing.
    write.settle({ tasks: [task("a", { title: "Mine", priority: "high", updatedAt: at(8) })] });
    emit({ table: "tasks", kind: "upsert", row: task("a", { title: "Mine", updatedAt: at(8) }) });
    expect(titleOf(store, "a")).toBe("Mine");
    expect(store.getSnapshot().bundle.tasks.find((t) => t.id === "a")?.priority).toBe("high");
  });
});

describe("TS-3a: the snapshot comes from the collections", () => {
  it("shows what the collection holds, with overlays on top, and keeps arrays while nothing changed", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { title: "Server", updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);
    const tasks = store.collection("tasks");
    expect(tasks?.status).toBe("ready");
    expect(tasks?.has("a")).toBe(true);
    const first = store.getSnapshot();
    expect(first.bundle.tasks.map((t) => t.id)).toEqual(["a"]);

    // A live row lands in the collection and the snapshot together.
    emit({ table: "tasks", kind: "upsert", row: task("b", { updatedAt: at(6) }) });
    expect(tasks?.has("b")).toBe(true);
    const second = store.getSnapshot();
    expect(second.bundle.tasks.map((t) => t.id)).toEqual(["a", "b"]);
    // Tables nothing touched keep their arrays (no redraw).
    expect(second.bundle.buckets).toBe(first.bundle.buckets);
    expect(second.completions).toBe(first.completions);

    // An overlay shows over the collection's row, which stays the server's.
    const write = store.begin([{ table: "tasks", patch: { id: "a", fields: { title: "Typed" } } }]);
    expect(titleOf(store, "a")).toBe("Typed");
    expect((tasks?.get("a") as { title?: string } | undefined)?.title).toBe("Server");
    write.fail();
    expect(titleOf(store, "a")).toBe("Server");

    // A delete leaves both.
    emit({ table: "tasks", kind: "delete", id: "b" });
    expect(tasks?.has("b")).toBe(false);
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["a"]);
  });

  it("dispose cleans the collections up and makes none again", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);
    const tasks = store.collection("tasks");
    store.dispose({ persist: false });
    await tick();
    expect(tasks?.status).toBe("cleaned-up");
    // A late subscriber restarts it: it must come back empty.
    const late = tasks?.subscribeChanges(() => undefined, { includeInitialState: true });
    expect(tasks?.size).toBe(0);
    late?.unsubscribe();
    expect(store.collection("tasks")).toBeNull();
    expect(store.getSnapshot().bundle.tasks).toEqual([]);
  });
});

describe("one-field rollback (AC12.8)", () => {
  it("a server refusal rolls back that one field; nothing reloads", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { title: "Before", updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);
    const readsBefore = server.syncRead.mock.calls.length;

    const title = store.begin([{ table: "tasks", patch: { id: "a", fields: { title: "Typed" } } }]);
    const priority = store.begin([
      { table: "tasks", patch: { id: "a", fields: { priority: "high" } } },
    ]);
    title.fail();
    const shown = store.getSnapshot().bundle.tasks.find((t) => t.id === "a");
    expect(shown?.title).toBe("Before");
    expect(shown?.priority).toBe("high");
    priority.settle({
      tasks: [task("a", { title: "Before", priority: "high", updatedAt: at(6) })],
    });
    await tick();
    expect(server.syncRead.mock.calls.length).toBe(readsBefore);
  });

  it("a teammate's newer write to the same field wins once yours fails", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { title: "Before", updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);
    const write = store.begin([{ table: "tasks", patch: { id: "a", fields: { title: "Mine" } } }]);
    emit({ table: "tasks", kind: "upsert", row: task("a", { title: "Theirs", updatedAt: at(9) }) });
    expect(titleOf(store, "a")).toBe("Mine");
    write.fail();
    expect(titleOf(store, "a")).toBe("Theirs");
  });
});

describe("a delete stays deleted", () => {
  /** Hold the next read of `table`; `release(rows)` answers it with those rows. */
  function holdRead(server: ReturnType<typeof fakeServer>, table: SyncTableName) {
    const real = server.syncRead.getMockImplementation();
    let release: (rows: ServerRow[]) => void = () => {};
    let held = false;
    server.syncRead.mockImplementation(async (input: SyncReadInput) => {
      if (input.table !== table || held || !real) return real?.(input) as never;
      held = true;
      const rows = await new Promise<ServerRow[]>((resolve) => {
        release = resolve;
      });
      return {
        rows,
        deleted: [],
        maxUpdatedAt:
          rows
            .map((r) => r.updatedAt ?? "")
            .sort()
            .pop() ?? null,
        truncated: null,
      };
    });
    return (rows: ServerRow[]) => release(rows);
  }

  it("a read that started before a delete answer doesn't bring the row back", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) }), task("b", { updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);
    const release = holdRead(server, "tasks");
    const reading = store.syncNow();
    await tick();
    const write = store.begin([{ table: "tasks", remove: "a" }]);
    write.settle({ tasks: [task("a", { deletedAt: at(20), updatedAt: at(20) })] });
    release([task("a", { updatedAt: at(5) }), task("b", { updatedAt: at(5) })]);
    await reading;
    await settled(store);
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["b"]);
  });

  it("nor before a teammate's delete arriving live", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);
    const release = holdRead(server, "tasks");
    const reading = store.syncNow();
    await tick();
    emit({
      table: "tasks",
      kind: "upsert",
      row: task("a", { deletedAt: at(20), updatedAt: at(20) }),
    });
    release([task("a", { updatedAt: at(5) })]);
    await reading;
    await settled(store);
    expect(store.getSnapshot().bundle.tasks).toEqual([]);
    // A later restore (a newer stamp) still comes back.
    emit({ table: "tasks", kind: "upsert", row: task("a", { updatedAt: at(25) }) });
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["a"]);
  });

  it("a task leaving my queue isn't put back by a read already on its way", async () => {
    const server = fakeServer();
    const entry: TaskQueueEntry = {
      id: "q1",
      workspaceId: WS,
      userId: ME,
      taskId: "a",
      position: "0000000001",
      queuedAt: at(1),
      updatedAt: at(1),
    };
    server.tables.tasks = [task("a")];
    server.tables.queue = [entry];
    const { store } = makeStore(server);
    await settled(store);
    expect(store.getSnapshot().queue.map((e) => e.id)).toEqual(["q1"]);
    const release = holdRead(server, "queue");
    const reading = store.syncNow();
    await tick();
    // A queue op answers: my queue is empty now.
    await store.queueOp(
      (mine) => mine.filter((e) => e.taskId !== "a"),
      async () => [],
    );
    release([entry]);
    await reading;
    await settled(store);
    expect(store.getSnapshot().queue).toEqual([]);
  });
});

describe("offline: captures and check-offs (default g)", () => {
  it("an older build's copy is read again, but what waited in it is still sent", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const cache = memoryCache();
    cache.records.set(cacheKey(ME, WS), {
      v: 1,
      savedAt: 0,
      tables: { tasks: { rows: [task("stale-from-old-build")], cursor: at(1) } },
      restLoaded: true,
      outbox: [{ kind: "create", id: "op-old", task: task("waited", { title: "Waited" }) }],
    });
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache,
      timing: { persistMs: 0, throttleMs: 0 },
    });
    const release = store.acquire();
    await settled(store);
    expect(server.created.map((t) => t.id)).toEqual(["waited"]);
    expect(
      store
        .getSnapshot()
        .bundle.tasks.map((t) => t.id)
        .sort(),
    ).toEqual(["a", "waited"]);
    release();
  });

  it("what waited on the device is sent after a reload, once", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const first = makeStore(server);
    await settled(first.store);
    server.goOffline();
    first.store.wentOffline();
    first.store.enqueue({ kind: "create", id: "op-1", task: task("kept", { title: "Kept" }) });
    first.release();
    await first.store.whenPersisted();
    first.store.dispose();

    // Reopened (the app reloaded), the network back.
    server.goOnline();
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache: first.cache,
      timing: { persistMs: 0, throttleMs: 0 },
    });
    const release = store.acquire();
    await settled(store);
    expect(store.getSnapshot().pending).toBe(0);
    expect(server.created.map((t) => t.id)).toEqual(["kept"]);
    expect(titleOf(store, "kept")).toBe("Kept");
    release();
  });

  it("a capture queued before the copy is read shows once and is sent once, with the copy's", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const first = makeStore(server);
    await settled(first.store);
    server.goOffline();
    first.store.wentOffline();
    first.store.enqueue({ kind: "create", id: "op-old", task: task("old", { title: "Old" }) });
    first.release();
    await first.store.whenPersisted();
    first.store.dispose();

    // The next store queues a capture before it was ever held (no copy read yet).
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache: first.cache,
      timing: { persistMs: 0, throttleMs: 0 },
    });
    store.enqueue({ kind: "create", id: "op-new", task: task("new", { title: "New" }) });
    await store.whenPersisted();
    server.goOnline();
    const release = store.acquire();
    await settled(store);
    expect(store.getSnapshot().pending).toBe(0);
    expect(server.created.map((t) => t.id).sort()).toEqual(["new", "old"]);
    expect(store.getSnapshot().bundle.tasks.filter((t) => t.id === "new")).toHaveLength(1);
    release();
  });

  it("queue on the device and flush in order on reconnect, without duplicates", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const { store, cache } = makeStore(server);
    await settled(store);

    server.goOffline();
    store.wentOffline();
    expect(store.getSnapshot().offline).toBe(true);
    store.enqueue({ kind: "create", id: "op-1", task: task("new-1", { title: "Call the bank" }) });
    store.enqueue({
      kind: "status",
      id: "op-2",
      taskId: "a",
      status: "done",
      fields: { status: "done", statusCategory: "done" },
    });
    let snap = store.getSnapshot();
    expect(snap.pending).toBe(2);
    expect(titleOf(store, "new-1")).toBe("Call the bank");
    expect(snap.bundle.tasks.find((t) => t.id === "a")?.status).toBe("done");
    // Kept with the device copy, so a reload offline still has them.
    await store.whenPersisted();
    expect(cache.records.get(cacheKey(ME, WS))?.outbox).toHaveLength(2);

    // A flush attempt while still offline sends nothing.
    await store.flush();
    expect(server.created).toHaveLength(0);

    server.goOnline();
    await store.syncNow();
    await settled(store);
    snap = store.getSnapshot();
    expect(snap.offline).toBe(false);
    expect(snap.pending).toBe(0);
    expect(server.created.map((t) => t.id)).toEqual(["new-1"]);
    expect(server.statusCalls).toEqual([{ taskId: "a", status: "done" }]);
    expect((server.tables.tasks as Task[]).filter((t) => t.id === "new-1")).toHaveLength(1);
    expect(snap.bundle.tasks.find((t) => t.id === "a")?.status).toBe("done");

    // Sent again (an answer lost on the way): still one task.
    store.enqueue({ kind: "create", id: "op-3", task: task("new-1", { title: "Call the bank" }) });
    await settled(store);
    expect((server.tables.tasks as Task[]).filter((t) => t.id === "new-1")).toHaveLength(1);
  });

  it("a queued change the server refuses is dropped and shows the server's row", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);
    store.wentOffline();
    store.enqueue({
      kind: "status",
      id: "op-1",
      taskId: "gone",
      status: "done",
      fields: { status: "done" },
    });
    store.enqueue({
      kind: "status",
      id: "op-2",
      taskId: "a",
      status: "done",
      fields: { status: "done", statusCategory: "done" },
    });
    await store.syncNow();
    await settled(store);
    expect(store.getSnapshot().pending).toBe(0);
    expect(server.statusCalls.map((c) => c.taskId)).toEqual(["a"]);
  });
});

describe("outbox order (a live write never jumps a waiting one)", () => {
  it("a check-off made while an older one for the same task is flushing waits behind it", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const { store } = makeStore(server);
    await settled(store);

    // Hold the server's answer to the first (queued) status write.
    const tasksApi = server.runtime.tasks as unknown as {
      opSetStatus: (input: { taskId: string; status: string }) => Promise<Task>;
    };
    const real = tasksApi.opSetStatus;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    tasksApi.opSetStatus = async (input) => {
      calls += 1;
      if (calls === 1) await gate;
      return real(input);
    };

    // An older check-off waits in the outbox; the flush is sending it now.
    store.enqueue({
      kind: "status",
      id: "op-old",
      taskId: "a",
      status: "done",
      fields: { status: "done", statusCategory: "done" },
    });
    await tick();
    expect(store.hasOutboxEntries("a")).toBe(true);

    // The person un-checks it before that answer comes back.
    const sent = store.sendStatus({
      taskId: "a",
      status: "todo",
      fields: { status: "todo", statusCategory: "todo" },
    });
    expect(await sent).toBe("queued");

    release();
    await settled(store);
    // In the order they were made: the newer change is the one that stays.
    expect(server.statusCalls.map((c) => c.status)).toEqual(["done", "todo"]);
    expect((server.tables.tasks as Task[]).find((t) => t.id === "a")?.status).toBe("todo");
    expect(store.getSnapshot().pending).toBe(0);
  });
});

describe("the device copy is one person's", () => {
  async function persisted(store: WorkspaceStore) {
    await settled(store);
    store.persistNow();
    await store.whenPersisted();
  }

  it("sign-out wipes every copy and stops the stores", async () => {
    const cache = memoryCache();
    setStoreOptionsForTests({ cache, timing: { persistMs: 0, throttleMs: 0 } });
    try {
      const server = fakeServer();
      server.tables.tasks = [task("private-plan")];
      const store = workspaceStore(server.runtime, ME, WS);
      const release = store.acquire();
      await persisted(store);
      expect(cache.records.size).toBe(1);

      // What the SIGNED_OUT event and account deletion call.
      await wipeSyncCopies();
      expect(cache.records.size).toBe(0);
      // Nothing is written back after sign-out.
      store.persistNow();
      await store.whenPersisted();
      expect(cache.records.size).toBe(0);
      release();
    } finally {
      setStoreOptionsForTests({});
    }
  });

  it("sign-out keeps what waits to sync (rows go) and sends it when that person signs back in", async () => {
    const cache = memoryCache();
    setStoreOptionsForTests({ cache, timing: { persistMs: 0, throttleMs: 0 } });
    try {
      const server = fakeServer();
      server.tables.tasks = [task("private-plan")];
      const store = workspaceStore(server.runtime, ME, WS);
      const release = store.acquire();
      await persisted(store);
      // Captured offline; then auth-js signs the person out on its own (the
      // refresh token died). The capture isn't written to the copy yet.
      server.goOffline();
      store.wentOffline();
      store.enqueue({ kind: "create", id: "op-1", task: task("on-the-plane") });
      expect(waitingSyncCount()).toBe(1);

      await wipeSyncCopies();
      const copy = cache.records.get(cacheKey(ME, WS));
      expect(copy?.outbox).toHaveLength(1);
      expect(copy?.tables).toEqual({}); // no rows stay
      release();

      // Someone else signs in on this device: the first person's capture stays.
      await attachSyncUser("user-other");
      expect(cache.records.get(cacheKey(ME, WS))?.outbox).toHaveLength(1);

      // The person signs back in: the capture goes out, once.
      server.goOnline();
      await attachSyncUser(ME);
      const back = workspaceStore(server.runtime, ME, WS);
      const releaseBack = back.acquire();
      await settled(back);
      await back.flush();
      await settled(back);
      expect(server.created.map((t) => t.id)).toEqual(["on-the-plane"]);
      expect(back.getSnapshot().pending).toBe(0);
      releaseBack();
    } finally {
      setStoreOptionsForTests({});
    }
  });

  it("account deletion wipes what waits too", async () => {
    const cache = memoryCache();
    setStoreOptionsForTests({ cache, timing: { persistMs: 0, throttleMs: 0 } });
    try {
      const server = fakeServer();
      const store = workspaceStore(server.runtime, ME, WS);
      const release = store.acquire();
      await persisted(store);
      store.wentOffline();
      store.enqueue({ kind: "create", id: "op-1", task: task("gone-with-it") });
      await store.whenPersisted();
      await wipeSyncCopies({ keepWaiting: false });
      expect(cache.records.size).toBe(0);
      release();
    } finally {
      setStoreOptionsForTests({});
    }
  });

  it("a session that merely failed to load (an expired token offline) keeps the copy and what waits", async () => {
    const cache = memoryCache();
    setStoreOptionsForTests({ cache, timing: { persistMs: 0, throttleMs: 0 } });
    try {
      const server = fakeServer();
      server.tables.tasks = [task("a")];
      const store = workspaceStore(server.runtime, ME, WS);
      const release = store.acquire();
      await persisted(store);
      store.wentOffline();
      store.enqueue({ kind: "create", id: "op-1", task: task("on-the-plane") });
      release();

      await attachSyncUser(null);
      await store.whenPersisted();
      const copy = cache.records.get(cacheKey(ME, WS));
      expect(copy?.outbox).toHaveLength(1);
      expect(((copy?.tables.tasks?.rows ?? []) as Task[]).map((t) => t.id)).toEqual(["a"]);
    } finally {
      setStoreOptionsForTests({});
    }
  });

  it("copies of workspaces no longer on your list go", async () => {
    const cache = memoryCache();
    setStoreOptionsForTests({ cache, timing: { persistMs: 0, throttleMs: 0 } });
    try {
      const server = fakeServer();
      server.tables.tasks = [task("a")];
      for (const ws of ["ws-kept", "ws-left"]) {
        const store = workspaceStore(server.runtime, ME, ws);
        const release = store.acquire();
        await persisted(store);
        release();
      }
      await keepWorkspaceCopies(ME, ["ws-kept"]);
      expect([...cache.records.keys()]).toEqual([cacheKey(ME, "ws-kept")]);
    } finally {
      setStoreOptionsForTests({});
    }
  });

  it("another person never sees the first one's copy", async () => {
    const cache = memoryCache();
    setStoreOptionsForTests({ cache, timing: { persistMs: 0, throttleMs: 0 } });
    try {
      const server = fakeServer();
      server.tables.tasks = [task("a-secret", { title: "A's private task" })];
      const a = workspaceStore(server.runtime, "user-a", WS);
      const releaseA = a.acquire();
      await persisted(a);
      releaseA();
      expect(cache.records.has(cacheKey("user-a", WS))).toBe(true);

      // B signs in on the same device: A's copy goes; B's store starts empty.
      await attachSyncUser("user-b");
      expect([...cache.records.keys()].some((k) => k.startsWith("user-a:"))).toBe(false);
      server.tables.tasks = [];
      const b = workspaceStore(server.runtime, "user-b", WS);
      expect(b).not.toBe(a);
      const seen: string[] = [];
      const stop = b.subscribe(() => {
        for (const t of b.getSnapshot().bundle.tasks) seen.push(t.title);
      });
      const releaseB = b.acquire();
      await settled(b);
      stop();
      expect(seen).not.toContain("A's private task");
      expect(b.getSnapshot().bundle.tasks).toEqual([]);
      releaseB();
    } finally {
      setStoreOptionsForTests({});
    }
  });

  it("a project's tasks leave the device once access to it is taken away", async () => {
    const server = fakeServer();
    server.tables.tasks = [
      task("mine", { bucketId: "inbox" }),
      task("in-private-1", { bucketId: "p1" }),
      task("in-private-2", { bucketId: "p1" }),
    ];
    const cache = memoryCache();
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache,
      timing: { persistMs: 0, throttleMs: 0, accessCheckMs: 0 },
    });
    const release = store.acquire();
    await settled(store);
    store.persistNow();
    await store.whenPersisted();

    // The project was made private: RLS hides its tasks. No delete reaches
    // the device, and a delta never returns them.
    server.tables.tasks = (server.tables.tasks as Task[]).filter((t) => t.bucketId !== "p1");
    await store.syncNow();
    await settled(store);

    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["mine"]);
    const copy = cache.records.get(cacheKey(ME, WS));
    const cachedIds = ((copy?.tables.tasks?.rows ?? []) as Task[]).map((t) => t.id);
    expect(cachedIds).toEqual(["mine"]);
    release();
  });
});

describe("what changes without a stamp (sharing, TV-D10)", () => {
  it("a task shared with you since arrives at the access check, read by id", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache: memoryCache(),
      timing: { persistMs: 0, throttleMs: 0, accessCheckMs: 0 },
    });
    const release = store.acquire();
    await settled(store);
    // A project was shared with you: its old task (an old stamp) is visible now.
    // (Its stamp is older than any delta's lookback.)
    (server.tables.tasks as Task[]).push(
      task("shared", { updatedAt: "2026-10-01T08:00:00.000000+00:00" }),
    );
    await store.syncNow();
    await settled(store);
    expect(
      store
        .getSnapshot()
        .bundle.tasks.map((t) => t.id)
        .sort(),
    ).toEqual(["a", "shared"]);
    expect(server.reads.some((r) => r.table === "tasks" && r.ids?.includes("shared"))).toBe(true);
    release();
  });

  it("a project shared with you brings its statuses at once (the access check runs when the projects change)", async () => {
    const server = fakeServer();
    const project = (id: string) => ({
      id,
      workspaceId: WS,
      ownerId: "u-mate",
      name: id,
      isSystem: false,
      group: null,
      position: id,
      createdAt: at(0),
      updatedAt: at(1),
      deletedAt: null,
    });
    server.tables.buckets = [project("mine")];
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache: memoryCache(),
      // Not the periodic check: only the projects changing can run it.
      timing: { persistMs: 0, throttleMs: 0, accessCheckMs: 60 * 60_000 },
    });
    const release = store.acquire();
    await settled(store);
    // A first delta, so the store is past its first load.
    await store.syncNow();
    await settled(store);
    server.tables.buckets = [project("mine"), project("shared")];
    server.tables.statuses = [
      { id: "st-shared", projectId: "shared", updatedAt: "2026-10-01T08:00:00.000000+00:00" },
    ] as unknown as ServerRow[];
    await store.syncNow();
    await settled(store);
    expect(store.getSnapshot().bundle.statuses?.map((s) => s.id)).toEqual(["st-shared"]);
    release();
  });

  it("projects and areas are read whole each time, so one shown or hidden by sharing follows", async () => {
    const server = fakeServer();
    const area = (id: string) => ({ id, workspaceId: WS, name: id, updatedAt: at(1) });
    server.tables.areas = [area("work")];
    const { store } = makeStore(server);
    await settled(store);
    expect(store.getSnapshot().bundle.areas?.map((a) => a.id)).toEqual(["work"]);
    // A project in "home" was shared with you; "work"'s only project wasn't any more.
    server.tables.areas = [area("home")];
    await store.syncNow();
    await settled(store);
    expect(store.getSnapshot().bundle.areas?.map((a) => a.id)).toEqual(["home"]);
    const areaReads = server.reads.filter((r) => r.table === "areas");
    expect(areaReads.every((r) => r.since === null)).toBe(true);
  });
});

describe("staying honest about the copy", () => {
  it("a later read the server refuses says the copy isn't up to date, and keeps it", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    const { store } = makeStore(server);
    await settled(store);
    server.refuseReads("JWT expired");
    await store.syncNow();
    await settled(store);
    let snap = store.getSnapshot();
    expect(snap.error).toBeNull();
    expect(snap.syncError).toBe("JWT expired");
    expect(snap.bundle.tasks.map((t) => t.id)).toEqual(["a"]);
    server.refuseReads(null);
    await store.syncNow();
    await settled(store);
    snap = store.getSnapshot();
    expect(snap.syncError).toBeNull();
  });

  it("opening Tasks makes your Inbox when you have none", async () => {
    const server = fakeServer();
    const { store } = makeStore(server);
    await settled(store);
    const inbox = store.getSnapshot().bundle.buckets.find((b) => b.isSystem);
    expect(inbox?.ownerId).toBe(ME);
  });

  it("two tabs never drop each other's waiting captures", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    const cache = memoryCache();
    const timing = { persistMs: 0, throttleMs: 0, retryMs: 60_000 };
    const tabA = new WorkspaceStore(server.runtime, ME, WS, { cache, timing });
    const tabB = new WorkspaceStore(server.runtime, ME, WS, { cache, timing });
    const releaseA = tabA.acquire();
    const releaseB = tabB.acquire();
    await settled(tabA);
    await settled(tabB);
    server.goOffline();
    tabA.wentOffline();
    tabB.wentOffline();
    tabA.enqueue({ kind: "create", id: "from-a", task: task("captured-in-a") });
    await tabA.whenPersisted();
    // Tab B writes its copy after A: A's capture stays, and B takes it on.
    tabB.persistNow();
    await tabB.whenPersisted();
    const copy = cache.records.get(cacheKey(ME, WS));
    expect(((copy?.outbox ?? []) as { id: string }[]).map((e) => e.id)).toEqual(["from-a"]);
    expect(tabB.getSnapshot().pending).toBe(1);
    releaseA();
    releaseB();
  });

  it("every surface's queue ops share one chain: an earlier answer never clears a later line-up", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a"), task("b")];
    const { store } = makeStore(server);
    await settled(store);
    const entry = (taskId: string): TaskQueueEntry => ({
      id: `q-${taskId}`,
      workspaceId: WS,
      userId: ME,
      taskId,
      position: taskId,
      queuedAt: at(1),
      updatedAt: at(1),
    });
    let first: (rows: TaskQueueEntry[]) => void = () => {};
    const one = store.queueOp(
      (mine) => [...mine, entry("a")],
      () =>
        new Promise<TaskQueueEntry[]>((resolve) => {
          first = resolve;
        }),
    );
    // Another surface queues b meanwhile.
    const two = store.queueOp(
      (mine) => [...mine, entry("b")],
      async () => [entry("a"), entry("b")],
    );
    expect(store.getSnapshot().queue.map((e) => e.taskId)).toEqual(["a", "b"]);
    await tick();
    first([entry("a")]);
    await one;
    // The first answer (only a) doesn't hide b, still on its way.
    expect(store.getSnapshot().queue.map((e) => e.taskId)).toEqual(["a", "b"]);
    await two;
    expect(store.getSnapshot().queue.map((e) => e.taskId)).toEqual(["a", "b"]);
  });
});

// ── TV-D11b ─────────────────────────────────────────────────────────────────

const queueRow = (id: string, taskId: string, updatedAt: string): TaskQueueEntry => ({
  id,
  workspaceId: WS,
  userId: ME,
  taskId,
  position: id,
  queuedAt: updatedAt,
  updatedAt,
});

const tagLink = (id: string, entityId: string, updatedAt: string) => ({
  id,
  workspaceId: WS,
  tagId: "tag-1",
  entityType: "task",
  entityId,
  createdAt: updatedAt,
  updatedAt,
});

describe("tombstones: hard deletes delta too (TV-D11b)", () => {
  it("the queue and tag links read only what changed, and a hard delete leaves the copy", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a"), task("b")];
    server.tables.queue = [queueRow("q-a", "a", at(2)), queueRow("q-b", "b", at(2))];
    server.tables.tagLinks = [tagLink("l-a", "a", at(2)), tagLink("l-b", "b", at(2))];
    const { store } = makeStore(server);
    await settled(store);
    expect(
      store
        .getSnapshot()
        .queue.map((e) => e.id)
        .sort(),
    ).toEqual(["q-a", "q-b"]);

    // A teammate takes b out of my queue and a tag off a; a new link lands.
    server.tables.queue = [queueRow("q-a", "a", at(2))];
    server.graves.queue = [{ id: "q-b", at: at(20) }];
    server.tables.tagLinks = [tagLink("l-b", "b", at(2)), tagLink("l-c", "a", at(21))];
    server.graves.tagLinks = [{ id: "l-a", at: at(20) }];
    server.reads.length = 0;
    await store.syncNow();
    await settled(store);

    const queueRead = server.reads.find((r) => r.table === "queue");
    expect(queueRead?.since).toBe(stampMinus(at(2), 5 * 60_000));
    expect(store.getSnapshot().queue.map((e) => e.id)).toEqual(["q-a"]);
    expect(
      store
        .getSnapshot()
        .bundle.tagLinks.map((l) => l.id)
        .sort(),
    ).toEqual(["l-b", "l-c"]);
  });

  it("a database without tombstones answers whole, and the copy follows it", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    server.tables.relations = [
      { id: "r-1", updatedAt: at(2) },
      { id: "r-2", updatedAt: at(2) },
    ] as unknown as ServerRow[];
    server.wholeOnly.add("relations");
    const { store } = makeStore(server);
    await settled(store);
    expect(
      store
        .getSnapshot()
        .bundle.taskRelations.map((r) => r.id)
        .sort(),
    ).toEqual(["r-1", "r-2"]);
    // r-2 deleted for real, and no tombstone to say so: the whole answer does.
    server.tables.relations = [{ id: "r-1", updatedAt: at(2) }] as unknown as ServerRow[];
    await store.syncNow();
    await settled(store);
    expect(store.getSnapshot().bundle.taskRelations.map((r) => r.id)).toEqual(["r-1"]);
  });

  it("a tombstone older than a row the copy got since doesn't take it away", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    server.tables.queue = [queueRow("q-a", "a", at(2))];
    const { store } = makeStore(server);
    await settled(store);
    // Live: my queue op re-added it after the delete the delta is about to report.
    live.listener?.({
      type: "change",
      change: { table: "task_queue", kind: "upsert", row: queueRow("q-new", "a", at(25)) },
    });
    server.tables.queue = [queueRow("q-new", "a", at(25))];
    server.graves.queue = [{ id: "q-a", at: at(20) }];
    await store.syncNow();
    await settled(store);
    expect(store.getSnapshot().queue.map((e) => e.id)).toEqual(["q-new"]);
  });
});

describe("the grant feed (TV-D11b)", () => {
  function sharedStore(server: ReturnType<typeof fakeServer>) {
    return new WorkspaceStore(server.runtime, ME, WS, {
      cache: memoryCache(),
      // Not the periodic check: only the feed can bring these at once.
      timing: { persistMs: 0, throttleMs: 0, accessCheckMs: 60 * 60_000, accessDebounceMs: 0 },
    });
  }

  it("a task shared with you alone arrives at once, read by id, with its own rows", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    const store = sharedStore(server);
    const release = store.acquire();
    await settled(store);
    await store.syncNow();
    await settled(store);
    // Shared with you: an old task (its stamp is past any delta's lookback)
    // and its comment. No project changed.
    (server.tables.tasks as Task[]).push(
      task("shared", { updatedAt: "2026-10-01T08:00:00.000000+00:00" }),
    );
    server.tables.comments = [
      { id: "c-1", taskId: "shared", updatedAt: "2026-10-01T08:00:00.000000+00:00" },
    ] as unknown as ServerRow[];
    live.listener?.({
      type: "access",
      change: { id: "1", resourceType: "task", resourceId: "shared", changedAt: at(30) },
    });
    await settled(store);
    expect(
      store
        .getSnapshot()
        .bundle.tasks.map((t) => t.id)
        .sort(),
    ).toEqual(["a", "shared"]);
    expect(server.reads.some((r) => r.table === "tasks" && r.ids?.includes("shared"))).toBe(true);
    // A task new to you brings its comment count through the whole check.
    expect(store.getSnapshot().commentCounts.get("shared")).toBe(1);
    release();
  });

  it("a task moved into a project you can't see leaves at once, with its rows", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a"), task("moved")];
    server.tables.completions = [
      { id: "done-1", taskId: "moved", updatedAt: at(2) },
    ] as unknown as ServerRow[];
    const cache = memoryCache();
    const store = new WorkspaceStore(server.runtime, ME, WS, {
      cache,
      timing: { persistMs: 0, throttleMs: 0, accessCheckMs: 60 * 60_000, accessDebounceMs: 0 },
    });
    const release = store.acquire();
    await settled(store);
    // RLS hides it now; Realtime sends nothing for a row you can't see.
    server.tables.tasks = [task("a")];
    server.tables.completions = [];
    live.listener?.({
      type: "access",
      change: { id: "2", resourceType: "task", resourceId: "moved", changedAt: at(30) },
    });
    await settled(store);
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["a"]);
    expect(store.getSnapshot().completions).toEqual([]);
    // And off the device at once.
    await store.whenPersisted();
    const copy = cache.records.get(cacheKey(ME, WS));
    expect(((copy?.tables.tasks?.rows ?? []) as Task[]).map((t) => t.id)).toEqual(["a"]);
    release();
  });

  it("a project shared or unshared runs the whole check", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a"), task("in-p1", { bucketId: "p1" })];
    const store = sharedStore(server);
    const release = store.acquire();
    await settled(store);
    const syncIds = server.runtime.tasks.syncIds as unknown as { mock: { calls: unknown[] } };
    const before = syncIds.mock.calls.length;
    server.tables.tasks = [task("a")];
    live.listener?.({
      type: "access",
      change: { id: "3", resourceType: "bucket", resourceId: "p1", changedAt: at(30) },
    });
    await settled(store);
    expect(syncIds.mock.calls.length).toBeGreaterThan(before);
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["a"]);
    release();
  });

  it("a change missed while away is read with the next delta, and handled once", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a", { updatedAt: at(5) })];
    server.feed.push({ id: "0", resourceType: "task", resourceId: "old", changedAt: at(1) });
    const store = sharedStore(server);
    const release = store.acquire();
    await settled(store);
    // The session started after "0": the first read only takes the cursor.
    expect(server.syncAccessChanges.mock.calls[0]?.[0]).toMatchObject({ since: null });
    (server.tables.tasks as Task[]).push(
      task("shared", { updatedAt: "2026-10-01T08:00:00.000000+00:00" }),
    );
    server.feed.push({ id: "4", resourceType: "task", resourceId: "shared", changedAt: at(31) });
    await store.syncNow();
    await settled(store);
    expect(
      store
        .getSnapshot()
        .bundle.tasks.map((t) => t.id)
        .sort(),
    ).toEqual(["a", "shared"]);
    const readsOfShared = () =>
      server.reads.filter((r) => r.table === "tasks" && r.ids?.includes("shared")).length;
    const once = readsOfShared();
    // The next delta re-reads the feed's lookback window: "4" isn't handled again,
    // nor later, however long the feed stays quiet (its cursor doesn't move).
    await store.syncNow();
    await settled(store);
    expect(readsOfShared()).toBe(once);
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 60 * 60_000;
      await store.syncNow();
      await settled(store);
    } finally {
      Date.now = realNow;
    }
    expect(readsOfShared()).toBe(once);
    expect(server.reads.some((r) => r.ids?.includes("old"))).toBe(false);
    release();
  });
});

describe("search (TV-D11b)", () => {
  it("while the closed tasks are still loading, the server finds them and the store reads them in", async () => {
    const server = fakeServer();
    server.tables.tasks = [
      task("open-quokka", { title: "quokka open" }),
      task("done-quokka", { title: "quokka done", status: "done", statusCategory: "done" }),
    ];
    const release = server.holdRest();
    const { store } = makeStore(server);
    await store.whenLoaded();
    // Mid-load: the open tasks are in, the closed ones aren't yet.
    expect(store.getSnapshot().restLoaded).toBe(false);
    expect(store.coversSearch()).toBe(false);
    const ids = await store.searchTasks("quokka");
    expect(ids?.sort()).toEqual(["done-quokka", "open-quokka"]);
    expect(server.reads.some((r) => r.table === "tasks" && r.ids?.includes("done-quokka"))).toBe(
      true,
    );
    expect(store.getSnapshot().bundle.tasks.some((t) => t.id === "done-quokka")).toBe(true);
    release();
    await settled(store);
    // Once the copy holds everything, it answers alone: no server search.
    const calls = server.searchTasks.mock.calls.length;
    expect(store.coversSearch()).toBe(true);
    expect(await store.searchTasks("quokka")).toBeNull();
    expect(server.searchTasks.mock.calls.length).toBe(calls);
  });

  it("a copy cut at its ceiling asks the server, and reads only the matches it lacks", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("held", { title: "plan held" })];
    const { store } = makeStore(server);
    await settled(store);
    // A task past the read's ceiling: the copy never got it.
    (server.tables.tasks as Task[]).push(task("beyond", { title: "plan beyond" }));
    (store as unknown as { table(n: string): { truncated: unknown } }).table("tasks").truncated = {
      scope: "tasks",
      shown: 1,
      total: null,
    };
    server.reads.length = 0;
    const ids = await store.searchTasks("plan");
    expect(ids?.sort()).toEqual(["beyond", "held"]);
    expect(server.reads.map((r) => r.ids)).toEqual([["beyond"]]);
    expect(
      store
        .getSnapshot()
        .bundle.tasks.map((t) => t.id)
        .sort(),
    ).toEqual(["beyond", "held"]);
  });
});

describe("archived projects ride apart (TV-U6)", () => {
  const project = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    workspaceId: WS,
    ownerId: ME,
    name: id,
    isSystem: false,
    group: null,
    position: id,
    createdAt: at(0),
    updatedAt: at(1),
    deletedAt: null,
    ...over,
  });

  it("sets an archived project and its tasks apart, and keeps each list's identity while its rows do", async () => {
    const server = fakeServer();
    server.tables.buckets = [
      project("inbox-mine", { isSystem: true }),
      project("live"),
      project("old", { archivedAt: at(2) }),
    ];
    server.tables.tasks = [
      task("t-live", { bucketId: "live" }),
      task("t-old", { bucketId: "old" }),
    ];
    const { store } = makeStore(server);
    await settled(store);
    const first = store.getSnapshot().bundle;
    expect(first.buckets.map((b) => b.id)).toEqual(["inbox-mine", "live"]);
    expect(first.archivedBuckets?.map((b) => b.id)).toEqual(["old"]);
    expect(first.tasks.map((t) => t.id)).toEqual(["t-live"]);
    expect(first.archivedTasks?.map((t) => t.id)).toEqual(["t-old"]);

    // A task edit: both project lists, and the archived tasks, stay the same arrays.
    store.answer({
      tasks: [task("t-live", { bucketId: "live", title: "renamed", updatedAt: at(5) })],
    });
    const second = store.getSnapshot().bundle;
    expect(second.tasks[0]?.title).toBe("renamed");
    expect(second.buckets).toBe(first.buckets);
    expect(second.archivedBuckets).toBe(first.archivedBuckets);
    expect(second.archivedTasks).toBe(first.archivedTasks);

    // A project rename (the archived set unchanged): both task lists stay.
    store.answer({ buckets: [project("live", { name: "Live!", updatedAt: at(6) })] });
    const third = store.getSnapshot().bundle;
    expect(third.buckets.find((b) => b.id === "live")?.name).toBe("Live!");
    expect(third.tasks).toBe(second.tasks);
    expect(third.archivedTasks).toBe(second.archivedTasks);

    // An archive shown at once (an overlay): the project and its task move apart.
    const write = store.begin([
      { table: "buckets", patch: { id: "live", fields: { archivedAt: at(7) } } },
    ]);
    const fourth = store.getSnapshot().bundle;
    expect(fourth.buckets.map((b) => b.id)).toEqual(["inbox-mine"]);
    expect(fourth.tasks).toEqual([]);
    expect(fourth.archivedTasks?.map((t) => t.id).sort()).toEqual(["t-live", "t-old"]);
    write.fail();
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["t-live"]);
  });
});

describe("persistent refusal (DP-1, AC4)", () => {
  // A read the server refuses for good (a lost share, RLS saying no) stops the
  // automatic retries and stays on the sync card (`syncError`); a transient
  // failure keeps trying, backing off. Try now (`reload`) always reads.
  // Timers are faked from just before the failing read, so every retry the
  // store schedules is one the test controls.
  const refuseWith = (server: ReturnType<typeof fakeServer>, error: unknown) => {
    const real = server.syncRead.getMockImplementation()!;
    server.syncRead.mockImplementation(async () => {
      throw error;
    });
    return () => server.syncRead.mockImplementation(real);
  };

  /** How many catch-ups read the server so far (each reads `tasks` once). */
  const catchUps = (server: ReturnType<typeof fakeServer>) =>
    server.syncRead.mock.calls.filter(([input]) => input.table === "tasks").length;

  /** Open a store, then fail its next read with `error` under fake timers. */
  async function failingRead(error: unknown) {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    const { store, release } = makeStore(server);
    await settled(store);
    rs.useFakeTimers();
    const answer = refuseWith(server, error);
    void store.syncNow();
    await rs.advanceTimersByTimeAsync(100);
    return { server, store, release, answer, before: catchUps(server) };
  }

  it("persistent refusal stops the loop", async () => {
    const { server, store, release, answer, before } = await failingRead(
      new DbError({ message: "permission denied for table tasks", code: "42501" }),
    );
    try {
      expect(store.getSnapshot().syncError).toContain("permission denied");
      expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["a"]);
      await rs.advanceTimersByTimeAsync(5 * 60_000);
      expect(catchUps(server)).toBe(before);
      expect(store.getSnapshot().syncError).toContain("permission denied");
      // Try now still reads, and a server that answers again clears the card.
      answer();
      void store.reload();
      await rs.advanceTimersByTimeAsync(1000);
      expect(catchUps(server)).toBeGreaterThan(before);
      expect(store.getSnapshot().syncError).toBeNull();
    } finally {
      rs.useRealTimers();
      release();
    }
  });

  it("a 403 by status alone is refused for good too", async () => {
    const { server, store, release, before } = await failingRead(
      Object.assign(new Error("Forbidden"), { status: 403 }),
    );
    try {
      expect(store.getSnapshot().syncError).toBe("Forbidden");
      await rs.advanceTimersByTimeAsync(5 * 60_000);
      expect(catchUps(server)).toBe(before);
    } finally {
      rs.useRealTimers();
      release();
    }
  });

  it("a transient failure keeps trying, backing off, and clears once it reads", async () => {
    const { server, store, release, answer, before } = await failingRead(
      Object.assign(new Error("Service Unavailable"), { status: 503 }),
    );
    try {
      expect(store.getSnapshot().syncError).toBe("Service Unavailable");
      await rs.advanceTimersByTimeAsync(5 * 60_000);
      const tries = catchUps(server) - before;
      // Backing off to a 60 s cap: a handful of tries in 5 minutes, not a loop.
      expect(tries).toBeGreaterThanOrEqual(3);
      expect(tries).toBeLessThanOrEqual(20);
      answer();
      await rs.advanceTimersByTimeAsync(61_000);
      expect(store.getSnapshot().syncError).toBeNull();
    } finally {
      rs.useRealTimers();
      release();
    }
  });
});

describe("sync_pull (DP-3, AC6)", () => {
  /** The store's reads that didn't go through a sync_pull. */
  const directReads = (server: ReturnType<typeof fakeServer>) =>
    server.syncRead.mock.calls.length -
    server.syncPull.mock.calls.reduce((n, [input]) => n + input.lanes.length, 0);

  it("a first load is two sync_pulls: open tasks and everything small, then the rest", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("open"), task("done", { status: "done", statusCategory: "done" })];
    const { store } = makeStore(server);
    await settled(store);

    expect(server.syncPull).toHaveBeenCalledTimes(2);
    const [first, second] = server.syncPull.mock.calls.map(([input]) => input);
    expect(first!.workspaceId).toBe(WS);
    expect(first!.lanes.map((l) => l.table)).toEqual(
      SYNC_TABLES.filter((t) => t.phase === 1).map((t) => t.name),
    );
    expect(first!.lanes.find((l) => l.table === "tasks")?.part).toBe("open");
    expect(first!.lanes.every((l) => l.since === null)).toBe(true);
    expect(second!.lanes.map((l) => l.table).sort()).toEqual(
      ["tasks", ...SYNC_TABLES.filter((t) => t.phase === 2).map((t) => t.name)].sort(),
    );
    expect(second!.lanes.find((l) => l.table === "tasks")?.part).toBe("rest");
    expect(directReads(server)).toBe(0);
    expect(
      store
        .getSnapshot()
        .bundle.tasks.map((t) => t.id)
        .sort(),
    ).toEqual(["done", "open"]);
  });

  it("delta is one sync_pull", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a"), task("b"), task("c")];
    server.tables.queue = [queueRow("q-a", "a", at(2)), queueRow("q-b", "b", at(2))];
    server.tables.tagLinks = [tagLink("l-a", "a", at(2))];
    const { store } = makeStore(server);
    await settled(store);

    // Meanwhile: a renamed, b deleted, d added, q-b out of the queue for real.
    const rows = server.tables.tasks as Task[];
    rows[0] = { ...rows[0]!, title: "a renamed", updatedAt: at(10) };
    rows[1] = { ...rows[1]!, deletedAt: at(11), updatedAt: at(11) };
    rows.push(task("d", { updatedAt: at(12) }));
    server.tables.queue = [queueRow("q-a", "a", at(2))];
    server.graves.queue = [{ id: "q-b", at: at(13) }];
    server.syncPull.mockClear();
    server.syncRead.mockClear();

    await store.syncNow();
    await settled(store);

    expect(server.syncPull).toHaveBeenCalledTimes(1);
    expect(directReads(server)).toBe(0);
    const lanes = server.syncPull.mock.calls[0]![0].lanes;
    // Every lane, once: deltas from their cursors (the lookback early), the
    // whole-read lanes whole.
    expect(lanes.map((l) => l.table).sort()).toEqual(SYNC_TABLES.map((t) => t.name).sort());
    for (const t of SYNC_TABLES) {
      const lane = lanes.find((l) => l.table === t.name)!;
      if (!t.delta) expect(lane.since).toBeNull();
    }
    expect(lanes.find((l) => l.table === "tasks")?.since).toBe(stampMinus(at(1), 5 * 60_000));
    expect(lanes.find((l) => l.table === "queue")?.since).toBe(stampMinus(at(2), 5 * 60_000));
    expect(lanes.find((l) => l.table === "tasks")?.part).toBeUndefined();

    // Every lane lands as it did through the per-table reads.
    const snap = store.getSnapshot();
    expect(snap.bundle.tasks.map((t) => t.id).sort()).toEqual(["a", "c", "d"]);
    expect(titleOf(store, "a")).toBe("a renamed");
    expect(snap.queue.map((e) => e.id)).toEqual(["q-a"]);
    expect(snap.bundle.tagLinks.map((l) => l.id)).toEqual(["l-a"]);
  });

  it("a lane past its ceiling reads on from where it stopped, in a later pull", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    const { store } = makeStore(server);
    await settled(store);

    // The tasks lane comes back cut at its ceiling once, then the rest.
    const real = server.syncRead.getMockImplementation()!;
    let cut = true;
    server.syncRead.mockImplementation(async (input: SyncReadInput) => {
      const res = await real(input);
      if (input.table === "tasks" && input.since && cut) {
        cut = false;
        return {
          ...res,
          rows: res.rows.slice(0, 1),
          maxUpdatedAt: at(20),
          truncated: { scope: "tasks", shown: 1, total: null },
        };
      }
      return res;
    });
    const rows = server.tables.tasks as Task[];
    rows.push(task("b", { updatedAt: at(20) }), task("c", { updatedAt: at(21) }));
    server.syncPull.mockClear();

    await store.syncNow();
    await settled(store);

    const pulls = server.syncPull.mock.calls.map(([input]) => input.lanes);
    expect(pulls).toHaveLength(2);
    expect(pulls[1]!.map((l) => l.table)).toEqual(["tasks"]);
    expect(pulls[1]![0]!.since).toBe(at(20));
    expect(
      store
        .getSnapshot()
        .bundle.tasks.map((t) => t.id)
        .sort(),
    ).toEqual(["a", "b", "c"]);
  });

  it("a refused pull is a refused read: the copy stays and says it isn't up to date", async () => {
    const server = fakeServer();
    server.tables.tasks = [task("a")];
    const { store } = makeStore(server);
    await settled(store);
    server.refuseReads("permission denied for function sync_pull");
    await store.syncNow();
    await settled(store);
    expect(store.getSnapshot().bundle.tasks.map((t) => t.id)).toEqual(["a"]);
    expect(store.getSnapshot().syncError).not.toBeNull();
  });
});

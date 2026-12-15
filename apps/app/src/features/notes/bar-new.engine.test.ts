// SN-9 · AC33: a note saved from the bar's ⌘↵ off Notes while offline waits on the device and
// syncs once the connection is back, body and all, with the Notes page never opened.
// Runs the real notes engine over an in-memory IndexedDB with a fake runtime whose network
// can be switched off.
// Run: bun run --cwd apps/app test src/features/notes/bar-new.engine.test.ts

import { afterAll, afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";

import type { ModuoRuntime } from "../../lib/runtime.types";
import { INBOX_FOLDER, PENDING_STOP_MS, quickSaveNote, stopWhenSynced } from "./bar-new";
import { openNotesDb, setNotesSignedIn } from "./sync/idb";
import { attachNotesUser, notesEngines } from "./sync/people";
import { fakeIdb } from "./sync/testing-idb";

rs.mock("y-indexeddb", () => ({
  IndexeddbPersistence: class {
    whenSynced = Promise.resolve();
    destroy() {
      return Promise.resolve();
    }
    clearData() {
      return Promise.resolve();
    }
  },
}));

const fake = fakeIdb();
const realIndexedDb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;

beforeAll(async () => {
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = fake.factory;
  await openNotesDb();
});

afterAll(() => {
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = realIndexedDb;
});

afterEach(() => {
  fake.reset();
  setNotesSignedIn(undefined);
});

const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));

function network() {
  const state = { online: false };
  const created: string[] = [];
  const pushes: { noteId: string; bodyText: string | null }[] = [];
  const offline = () => {
    if (!state.online) throw new TypeError("Failed to fetch");
  };
  const runtime = {
    notesV2: {
      create: rs.fn(async (args: { id: string }) => {
        offline();
        created.push(args.id);
        return {};
      }),
      pullDoc: async () => {
        offline();
        return { snapshotB64: null, docVersion: 0, updates: [] };
      },
      pushUpdates: rs.fn(
        async (input: { noteId: string; updates: unknown[]; bodyText: string | null }) => {
          offline();
          pushes.push({ noteId: input.noteId, bodyText: input.bodyText });
          return { inserted: input.updates.length };
        },
      ),
    },
  } as unknown as ModuoRuntime;
  return { state, created, pushes, runtime };
}

describe("⌘↵ off Notes while offline", () => {
  it("waits on the device, then sends the create and the body once back online", async () => {
    await attachNotesUser("user-a");
    const net = network();
    const made = quickSaveNote({
      runtime: net.runtime,
      workspaceId: "ws1",
      userId: "user-a",
      note: { folder: INBOX_FOLDER, title: "Call notes", body: "agenda item" },
    });
    expect(made).not.toBeNull();
    expect(await made!.saved).toBe("queued");
    await settle();
    expect(net.created).toEqual([]);
    // Its engine is still up, waiting for the connection.
    expect(notesEngines.all()).toHaveLength(1);

    net.state.online = true;
    window.dispatchEvent(new Event("online"));
    for (let i = 0; i < 40 && notesEngines.all().length > 0; i++) await settle(50);

    expect(net.created).toEqual([made!.id]);
    const ours = net.pushes.filter((p) => p.noteId === made!.id);
    expect(ours.length).toBeGreaterThan(0);
    expect(ours.some((p) => p.bodyText?.includes("agenda item"))).toBe(true);
    // Synced: the engine closed the note and stopped.
    expect(notesEngines.all()).toHaveLength(0);
  });
});

describe("when a quick save's engine stops", () => {
  function engineAt(first: "synced" | "pending" | "offline") {
    let listener: ((s: "synced" | "pending" | "offline") => void) | null = null;
    const calls: string[] = [];
    const engine = {
      flushNote: async () => {
        calls.push("flush");
      },
      onStatus: (l: (s: "synced" | "pending" | "offline") => void) => {
        listener = l;
        l(first);
        return () => {
          listener = null;
        };
      },
      closeNote: async () => {
        calls.push("close");
      },
      destroy: async () => {
        calls.push("destroy");
      },
    };
    return { engine, calls, set: (s: "synced" | "pending" | "offline") => listener?.(s) };
  }

  it("online: pushes, then closes the note and stops at once", async () => {
    const e = engineAt("synced");
    await stopWhenSynced(e.engine as never, "n1");
    expect(e.calls).toEqual(["flush", "close", "destroy"]);
  });

  it("offline: waits as long as it takes, then stops once synced", async () => {
    rs.useFakeTimers();
    try {
      const e = engineAt("offline");
      const done = stopWhenSynced(e.engine as never, "n1");
      await rs.advanceTimersByTimeAsync(PENDING_STOP_MS * 3);
      expect(e.calls).toEqual(["flush"]);
      e.set("synced");
      await done;
      expect(e.calls).toEqual(["flush", "close", "destroy"]);
    } finally {
      rs.useRealTimers();
    }
  });

  it("stuck on pending (another note's queue): gives up after a minute", async () => {
    rs.useFakeTimers();
    try {
      const e = engineAt("pending");
      const done = stopWhenSynced(e.engine as never, "n1");
      await rs.advanceTimersByTimeAsync(PENDING_STOP_MS - 1);
      expect(e.calls).toEqual(["flush"]);
      await rs.advanceTimersByTimeAsync(2);
      await done;
      expect(e.calls).toEqual(["flush", "close", "destroy"]);
    } finally {
      rs.useRealTimers();
    }
  });
});

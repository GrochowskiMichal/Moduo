import { describe, expect, it, rs } from "@rstest/core";
// DP-0 (specs/data-plane.md AC1): the people-now feed listens only to the
// statuses of the workspace's own members (the filter), and a burst of
// changes re-reads `chat_now` once, at most every 2 s (the settle).

rs.mock("../runtime.web.client", () => ({ supabaseClient: {} }));
rs.mock("./api", () => ({ readPeopleNow: async () => new Map() }));

import { createStatusesLive, statusesFilter } from "./live";
import type { PersonNow } from "./model";
import { PEOPLE_NOW_SETTLE_MS, PeopleNowStore } from "./store";

type Handler = (payload: unknown) => void;
type FakeChannel = {
  topic: string;
  bindings: { kind: string; filter: Record<string, unknown>; fn: Handler }[];
  removed: boolean;
};

function fakeClient() {
  const channels: FakeChannel[] = [];
  const client = {
    channel: (topic: string) => {
      const ch: FakeChannel = { topic, bindings: [], removed: false };
      channels.push(ch);
      const api = {
        on: (kind: string, filter: Record<string, unknown>, fn: Handler) => {
          ch.bindings.push({ kind, filter, fn });
          return api;
        },
        subscribe: () => api,
        __ch: ch,
      };
      return api;
    },
    removeChannel: (api: { __ch: FakeChannel }) => {
      api.__ch.removed = true;
      return Promise.resolve("ok");
    },
  };
  return { client: client as never, channels };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("statuses feed (DP-0)", () => {
  it("filtered and debounced: the filter names the workspace's members", () => {
    expect(statusesFilter(["a", "b"])).toBe("user_id=in.(a,b)");
    // Past Realtime's 100-value `in` filter, or with no list, the table's own
    // read rule is the only filter left.
    const many = Array.from({ length: 101 }, (_, i) => `u${i}`);
    expect(statusesFilter(many)).toBeUndefined();
    expect(statusesFilter([])).toBeUndefined();
  });

  it("subscribes inserts and updates of the members' statuses only", async () => {
    const { client, channels } = fakeClient();
    const asked: string[] = [];
    const live = createStatusesLive({
      client,
      memberIds: async (ws) => {
        asked.push(ws);
        return ["a", "b"];
      },
    });
    let changes = 0;
    const stop = live(() => {
      changes += 1;
    }, "ws-1");
    await settle();
    expect(asked).toEqual(["ws-1"]);
    expect(channels).toHaveLength(1);
    const pc = channels[0]!.bindings.filter((b) => b.kind === "postgres_changes");
    expect(pc.map((b) => b.filter.event).sort()).toEqual(["INSERT", "UPDATE"]);
    for (const b of pc) {
      expect(b.filter).toMatchObject({
        schema: "public",
        table: "user_statuses",
        filter: "user_id=in.(a,b)",
      });
    }
    pc[0]!.fn({});
    expect(changes).toBe(1);
    stop();
    expect(channels[0]!.removed).toBe(true);
  });

  it("falls back to no filter when the member list can't be read", async () => {
    const { client, channels } = fakeClient();
    const live = createStatusesLive({
      client,
      memberIds: async () => {
        throw new Error("offline");
      },
    });
    live(() => {}, "ws-1");
    await settle();
    expect(channels).toHaveLength(1);
    for (const b of channels[0]!.bindings.filter((x) => x.kind === "postgres_changes")) {
      expect(b.filter.filter).toBeUndefined();
    }
  });

  it("stopped before the member list arrives: nothing subscribes", async () => {
    const { client, channels } = fakeClient();
    let release: (ids: string[]) => void = () => {};
    const live = createStatusesLive({
      client,
      memberIds: () => new Promise<string[]>((r) => (release = r)),
    });
    const stop = live(() => {}, "ws-1");
    stop();
    release(["a"]);
    await settle();
    expect(channels.every((c) => c.removed)).toBe(true);
  });

  it("a burst of changes re-reads once, after the settle", async () => {
    const person = (id: string): PersonNow => ({
      userId: id,
      status: null,
      dnd: false,
      focusing: false,
      focusUntil: null,
      focusTaskId: null,
      focusTaskTitle: null,
    });
    let reads = 0;
    let fire: (() => void) | null = null;
    let liveWorkspace: string | null = null;
    const timers: { fn: () => void; ms: number }[] = [];
    const store = new PeopleNowStore("ws-1", {
      read: async () => {
        reads += 1;
        return new Map([["a", person("a")]]);
      },
      live: (onChange, workspaceId) => {
        fire = onChange;
        liveWorkspace = workspaceId;
        return () => {};
      },
      setInterval: () => 1,
      clearInterval: () => {},
      setTimeout: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length;
      },
      clearTimeout: () => {},
    });
    store.acquire();
    await settle();
    expect(reads).toBe(1);
    expect(liveWorkspace).toBe("ws-1");
    for (let i = 0; i < 5; i++) fire!();
    expect(reads).toBe(1);
    expect(timers).toHaveLength(1);
    expect(timers[0]!.ms).toBe(PEOPLE_NOW_SETTLE_MS);
    expect(PEOPLE_NOW_SETTLE_MS).toBe(2_000);
    timers[0]!.fn();
    await settle();
    expect(reads).toBe(2);
    fire!();
    expect(timers).toHaveLength(2);
  });
});

import { describe, expect, it, rs } from "@rstest/core";
// DP-0 (specs/data-plane.md AC1): one Realtime subscription to your own
// `chat_catchup` rows per person and socket, shared by Chat's store and the
// app-wide counts, instead of one each.

rs.mock("./runtime.web.client", () => ({ supabaseClient: {} }));

import { type CatchupEvent, listenCatchup } from "./runtime.web.catchup-live";

type Handler = (payload: unknown) => void;
type FakeChannel = {
  topic: string;
  bindings: { kind: string; filter: Record<string, unknown>; fn: Handler }[];
  status: ((s: string) => void) | null;
  removed: boolean;
};

function fakeSocket() {
  const channels: FakeChannel[] = [];
  const socket = {
    channel: (topic: string) => {
      const ch: FakeChannel = { topic, bindings: [], status: null, removed: false };
      channels.push(ch);
      const api = {
        on: (kind: string, filter: Record<string, unknown>, fn: Handler) => {
          ch.bindings.push({ kind, filter, fn });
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
    removeChannel: (api: { __ch: FakeChannel }) => {
      api.__ch.removed = true;
      return Promise.resolve("ok");
    },
  };
  const fire = (ch: FakeChannel, kind: string, payload: unknown) => {
    for (const b of ch.bindings) if (b.kind === kind) b.fn(payload);
  };
  return { socket: socket as never, channels, fire };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("listenCatchup (DP-0)", () => {
  it("one subscription, many listeners", () => {
    const { socket, channels, fire } = fakeSocket();
    const a: CatchupEvent[] = [];
    const b: CatchupEvent[] = [];
    const stopA = listenCatchup("me", (e) => a.push(e), socket);
    const stopB = listenCatchup("me", (e) => b.push(e), socket);
    expect(channels).toHaveLength(1);
    const binding = channels[0]!.bindings.find((x) => x.kind === "postgres_changes")!;
    expect(binding.filter).toMatchObject({
      event: "*",
      schema: "public",
      table: "chat_catchup",
      filter: "user_id=eq.me",
    });
    fire(channels[0]!, "postgres_changes", {
      eventType: "INSERT",
      new: { id: "k1", workspace_id: "ws-1" },
      old: {},
    });
    // A delete carries only the row's key, so its workspace is unknown.
    fire(channels[0]!, "postgres_changes", { eventType: "DELETE", new: {}, old: { id: "k1" } });
    expect(a).toEqual([
      { type: "change", workspaceId: "ws-1" },
      { type: "change", workspaceId: null },
    ]);
    expect(b).toEqual(a);
    stopA();
    expect(channels[0]!.removed).toBe(false);
    stopB();
    expect(channels[0]!.removed).toBe(true);
  });

  it("says joined and lost to every listener, and joined to a late one", async () => {
    const { socket, channels, fire } = fakeSocket();
    const a: CatchupEvent[] = [];
    const b: CatchupEvent[] = [];
    listenCatchup("me", (e) => a.push(e), socket);
    fire(channels[0]!, "system", { extension: "postgres_changes", status: "ok" });
    expect(a).toEqual([{ type: "joined" }]);
    listenCatchup("me", (e) => b.push(e), socket);
    await settle();
    expect(b).toEqual([{ type: "joined" }]);
    fire(channels[0]!, "system", { extension: "postgres_changes", status: "error" });
    expect(a.at(-1)).toEqual({ type: "lost" });
    expect(b.at(-1)).toEqual({ type: "lost" });
    channels[0]!.status?.("CHANNEL_ERROR");
    expect(a.at(-1)).toEqual({ type: "lost" });
  });

  it("each person and each socket get their own subscription", () => {
    const one = fakeSocket();
    const two = fakeSocket();
    listenCatchup("me", () => {}, one.socket);
    listenCatchup("you", () => {}, one.socket);
    listenCatchup("me", () => {}, two.socket);
    expect(one.channels).toHaveLength(2);
    expect(two.channels).toHaveLength(1);
    expect(one.channels[1]!.bindings[0]!.filter).toMatchObject({ filter: "user_id=eq.you" });
  });

  it("a stop called twice releases its hold once", () => {
    const { socket, channels } = fakeSocket();
    const stopA = listenCatchup("me", () => {}, socket);
    listenCatchup("me", () => {}, socket);
    stopA();
    stopA();
    expect(channels[0]!.removed).toBe(false);
  });

  it("after the last stop, the next listener opens a fresh subscription", () => {
    const { socket, channels } = fakeSocket();
    listenCatchup("me", () => {}, socket)();
    listenCatchup("me", () => {}, socket);
    expect(channels).toHaveLength(2);
    expect(channels[0]!.removed).toBe(true);
    expect(channels[1]!.removed).toBe(false);
  });
});

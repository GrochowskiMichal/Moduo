import { afterEach, describe, expect, it, rs } from "@rstest/core";

import { HEARTBEAT_MS, joinNoteLive } from "./runtime.web.notes-live";

const NOTE = "0b5c3a8e-6f1d-4c2a-9e7b-1a2b3c4d5e6f";
const OTHER = "1b5c3a8e-6f1d-4c2a-9e7b-1a2b3c4d5e6f";
const THIRD = "2b5c3a8e-6f1d-4c2a-9e7b-1a2b3c4d5e6f";

type Handler = (arg: any) => void;

class FakeChannel {
  handlers: Array<{ type: string; filter: any; cb: Handler }> = [];
  status: ((s: string) => void) | null = null;
  sent: unknown[] = [];
  on(type: string, filter: any, cb: Handler) {
    this.handlers.push({ type, filter, cb });
    return this;
  }
  subscribe(cb: (s: string) => void) {
    this.status = cb;
    return this;
  }
  send(msg: unknown) {
    this.sent.push(msg);
    return Promise.resolve("ok");
  }
  track() {
    this.sent.push("track");
    return Promise.resolve("ok");
  }
  emit(event: string, payload: unknown) {
    for (const h of this.handlers) if (h.filter.event === event) h.cb({ payload });
  }
}

/** `here` answers per call, for every note in it: an id list, or null (refused).
 *  DP-5: one `notes_live_here_many` call per beat answers `{ <note>: … }`. */
function fakeClient(here: Array<string[] | null> | string[] | null = ["me"]) {
  const queue =
    Array.isArray(here) && here.every((h) => h === null || Array.isArray(h))
      ? [...(here as Array<string[] | null>)]
      : null;
  const rpcCalls: Array<{ fn: string; args: any }> = [];
  const opened: Array<{ topic: string; opts: any; channel: FakeChannel }> = [];
  const removed: FakeChannel[] = [];
  const client = {
    rpc: async (fn: string, args: any) => {
      rpcCalls.push({ fn, args });
      const ids: string[] = args.p_note_ids ?? [];
      if (args.p_leaving)
        return { data: Object.fromEntries(ids.map((id) => [id, []])), error: null };
      const answer = queue ? (queue.length > 1 ? queue.shift() : queue[0]) : here;
      return { data: Object.fromEntries(ids.map((id) => [id, answer])), error: null };
    },
    channel: (topic: string, opts: unknown) => {
      const channel = new FakeChannel();
      opened.push({ topic, opts, channel });
      return channel;
    },
    removeChannel: async (channel: FakeChannel) => {
      removed.push(channel);
      return "ok";
    },
  };
  return { client: client as any, rpcCalls, opened, removed };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const handlers = () => {
  const got = { pulls: 0, viewers: [] as string[][] };
  return {
    got,
    join: {
      onPull: () => {
        got.pulls += 1;
      },
      onViewers: (v: string[]) => got.viewers.push(v),
    },
  };
};

describe("joinNoteLive", () => {
  it("listens on the person's own private topic and sends nothing over Realtime", async () => {
    const { client, opened } = fakeClient();
    const { join } = handlers();
    joinNoteLive(client, { noteId: NOTE, selfUserId: "me", ...join }, { sessionId: "s1" });
    await flush();
    expect(opened).toHaveLength(1);
    expect(opened[0].topic).toBe("notes-live:me");
    expect(opened[0].opts.config).toEqual({ private: true });
    opened[0].channel.status?.("SUBSCRIBED");
    expect(opened[0].channel.sent).toEqual([]);
  });

  it("says it's here through the server, which answers who is viewing", async () => {
    const { client, rpcCalls } = fakeClient([["me", "ada"]]);
    const { got, join } = handlers();
    const live = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...join },
      { sessionId: "s1" },
    );
    await flush();
    expect(rpcCalls[0]).toEqual({
      fn: "notes_live_here_many",
      args: { p_note_ids: [NOTE], p_session_id: "s1", p_leaving: false },
    });
    expect(got.viewers).toEqual([["me", "ada"]]);
    live.close();
  });

  it("re-asks quickly while refused (a just-created note), then keeps the slow beat", async () => {
    const { client, rpcCalls } = fakeClient([null, null, ["me"]]);
    const { got, join } = handlers();
    const live = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...join },
      { sessionId: "s1", earlyRetryMs: 0, heartbeatMs: 60_000 },
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(rpcCalls.filter((c) => !c.args.p_leaving)).toHaveLength(3);
    expect(got.viewers).toEqual([[], [], ["me"]]);
    live.close();
  });

  it("pulls when its note changed, ignores other notes, takes viewers from the server", async () => {
    const { client, opened } = fakeClient();
    const { got, join } = handlers();
    const live = joinNoteLive(client, { noteId: NOTE, selfUserId: "me", ...join });
    await flush();
    const ch = opened[0].channel;
    expect(got.pulls).toBe(1); // the catch-up when let in
    ch.emit("changed", { noteId: NOTE, pull: true });
    ch.emit("changed", { noteId: OTHER, pull: true });
    ch.emit("viewers", { noteId: NOTE, viewers: ["me", "ada"] });
    ch.emit("viewers", { noteId: OTHER, viewers: ["bob"] });
    expect(got.pulls).toBe(2);
    expect(got.viewers.at(-1)).toEqual(["me", "ada"]);
    live.close();
  });

  it("catches up with a pull on every join, the first one included", async () => {
    const { client, opened } = fakeClient();
    const { got, join } = handlers();
    const live = joinNoteLive(client, { noteId: NOTE, selfUserId: "me", ...join });
    await flush();
    const ch = opened[0].channel;
    expect(got.pulls).toBe(1); // let in by the heartbeat
    ch.status?.("SUBSCRIBED");
    expect(got.pulls).toBe(2); // joined after that: saves in between are caught up
    ch.status?.("CHANNEL_ERROR");
    ch.status?.("SUBSCRIBED");
    expect(got.pulls).toBe(3);
    live.close();
  });

  it("shares one topic between open notes and leaves it with the last one", async () => {
    const { client, opened, removed } = fakeClient();
    const a = joinNoteLive(client, { noteId: NOTE, selfUserId: "me", ...handlers().join });
    const b = joinNoteLive(client, { noteId: OTHER, selfUserId: "me", ...handlers().join });
    await flush();
    expect(opened).toHaveLength(1);
    a.close();
    expect(removed).toEqual([]);
    b.close();
    expect(removed).toEqual([opened[0].channel]);
  });

  it("says goodbye on close and reports nothing after", async () => {
    const { client, opened, rpcCalls } = fakeClient();
    const { got, join } = handlers();
    const live = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...join },
      { sessionId: "s1" },
    );
    await flush();
    const ch = opened[0].channel;
    live.close();
    const pullsAtClose = got.pulls;
    ch.emit("changed", { noteId: NOTE, pull: true });
    ch.emit("viewers", { noteId: NOTE, viewers: ["ada"] });
    await flush();
    expect(rpcCalls.at(-1)).toEqual({
      fn: "notes_live_here_many",
      args: { p_note_ids: [NOTE], p_session_id: "s1", p_leaving: true },
    });
    expect(got.pulls).toBe(pullsAtClose);
    expect(got.viewers).toEqual([["me"]]);
  });

  it("pulls once it is let in, so saves made before it was there aren't missed", async () => {
    const { client } = fakeClient([null, ["me"], ["me"]]);
    const { got, join } = handlers();
    const live = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...join },
      { earlyRetryMs: 0, heartbeatMs: 0 },
    );
    await new Promise((r) => setTimeout(r, 20));
    live.close();
    expect(got.pulls).toBe(1);
  });

  it("says goodbye only after the heartbeat in flight", async () => {
    let answer: (v: unknown) => void = () => {};
    const order: string[] = [];
    const client = {
      rpc: (_fn: string, args: any) => {
        order.push(args.p_leaving ? "bye" : "here");
        if (args.p_leaving) return Promise.resolve({ data: [], error: null });
        return new Promise((r) => {
          answer = r;
        }).then(() => {
          order.push("here answered");
          return { data: { [NOTE]: ["me"] }, error: null };
        });
      },
      channel: () => new FakeChannel(),
      removeChannel: async () => "ok",
    } as any;
    const live = joinNoteLive(client, { noteId: NOTE, selfUserId: "me", ...handlers().join });
    live.close();
    await flush();
    expect(order).toEqual(["here"]);
    answer(null);
    await new Promise((r) => setTimeout(r, 5));
    expect(order).toEqual(["here", "here answered", "bye"]);
  });
});

afterEach(() => {
  rs.useRealTimers();
});

describe("one beat for all notes (DP-5, AC10)", () => {
  const beats = (calls: Array<{ fn: string; args: any }>) => calls.filter((c) => !c.args.p_leaving);

  it("three open notes → one RPC per 20 s", async () => {
    rs.useFakeTimers();
    const { client, rpcCalls } = fakeClient([["me", "ada"]]);
    const seen: Record<string, string[][]> = { [NOTE]: [], [OTHER]: [], [THIRD]: [] };
    const join = (noteId: string) =>
      joinNoteLive(
        client,
        { noteId, selfUserId: "me", onPull: () => {}, onViewers: (v) => seen[noteId]!.push(v) },
        { sessionId: "tab" },
      );
    const open = [join(NOTE), join(OTHER), join(THIRD)];
    await rs.advanceTimersByTimeAsync(0);
    expect(beats(rpcCalls)).toHaveLength(1);
    expect(rpcCalls[0]).toEqual({
      fn: "notes_live_here_many",
      args: { p_note_ids: [NOTE, OTHER, THIRD], p_session_id: "tab", p_leaving: false },
    });
    expect(seen[NOTE]).toEqual([["me", "ada"]]);
    expect(seen[THIRD]).toEqual([["me", "ada"]]);

    await rs.advanceTimersByTimeAsync(HEARTBEAT_MS - 1);
    expect(beats(rpcCalls)).toHaveLength(1);
    await rs.advanceTimersByTimeAsync(1);
    expect(beats(rpcCalls)).toHaveLength(2);
    await rs.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(beats(rpcCalls)).toHaveLength(4);
    expect(beats(rpcCalls).every((c) => c.args.p_note_ids.length === 3)).toBe(true);
    expect(HEARTBEAT_MS).toBe(20_000);
    for (const live of open) live.close();
  });

  it("a closed note leaves the beat; its goodbye names it alone", async () => {
    rs.useFakeTimers();
    const { client, rpcCalls } = fakeClient();
    const a = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...handlers().join },
      { sessionId: "tab" },
    );
    const b = joinNoteLive(
      client,
      { noteId: OTHER, selfUserId: "me", ...handlers().join },
      { sessionId: "tab" },
    );
    await rs.advanceTimersByTimeAsync(0);
    a.close();
    await rs.advanceTimersByTimeAsync(0);
    expect(rpcCalls.at(-1)).toEqual({
      fn: "notes_live_here_many",
      args: { p_note_ids: [NOTE], p_session_id: "tab", p_leaving: true },
    });
    await rs.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(beats(rpcCalls).at(-1)?.args.p_note_ids).toEqual([OTHER]);
    b.close();
    await rs.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(beats(rpcCalls)).toHaveLength(2);
  });

  it("a note refused in the batch answers no viewers; the others answer theirs", async () => {
    rs.useFakeTimers();
    const rpcCalls: Array<{ fn: string; args: any }> = [];
    const client = {
      rpc: async (fn: string, args: any) => {
        rpcCalls.push({ fn, args });
        return { data: { [NOTE]: ["me"], [OTHER]: null }, error: null };
      },
      channel: () => new FakeChannel(),
      removeChannel: async () => "ok",
    } as any;
    const one = handlers();
    const two = handlers();
    const a = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...one.join },
      { earlyRetryMs: 50 },
    );
    const b = joinNoteLive(
      client,
      { noteId: OTHER, selfUserId: "me", ...two.join },
      { earlyRetryMs: 50 },
    );
    await rs.advanceTimersByTimeAsync(0);
    expect(one.got.viewers).toEqual([["me"]]);
    expect(one.got.pulls).toBe(1);
    expect(two.got.viewers).toEqual([[]]);
    expect(two.got.pulls).toBe(0);
    a.close();
    b.close();
  });

  it("the same note open twice in a tab says goodbye once, when the last closes", async () => {
    rs.useFakeTimers();
    const { client, rpcCalls } = fakeClient();
    const a = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...handlers().join },
      { sessionId: "tab" },
    );
    const b = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...handlers().join },
      { sessionId: "tab" },
    );
    await rs.advanceTimersByTimeAsync(0);
    expect(beats(rpcCalls)[0]?.args.p_note_ids).toEqual([NOTE]);
    a.close();
    await rs.advanceTimersByTimeAsync(0);
    expect(rpcCalls.filter((c) => c.args.p_leaving)).toEqual([]);
    b.close();
    await rs.advanceTimersByTimeAsync(0);
    expect(rpcCalls.filter((c) => c.args.p_leaving)).toHaveLength(1);
  });

  it("a server without the batch: one notes_live_here per note, as before", async () => {
    rs.useFakeTimers();
    const rpcCalls: Array<{ fn: string; args: any }> = [];
    const client = {
      rpc: async (fn: string, args: any) => {
        rpcCalls.push({ fn, args });
        if (fn === "notes_live_here_many")
          return {
            data: null,
            error: { message: "Could not find the function", code: "PGRST202" },
          };
        return { data: args.p_leaving ? [] : ["me"], error: null };
      },
      channel: () => new FakeChannel(),
      removeChannel: async () => "ok",
    } as any;
    const one = handlers();
    const a = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...one.join },
      { sessionId: "tab" },
    );
    const b = joinNoteLive(
      client,
      { noteId: OTHER, selfUserId: "me", ...handlers().join },
      { sessionId: "tab" },
    );
    await rs.advanceTimersByTimeAsync(0);
    expect(one.got.viewers).toEqual([["me"]]);
    expect(rpcCalls.filter((c) => c.fn === "notes_live_here").map((c) => c.args)).toEqual([
      { p_note_id: NOTE, p_session_id: "tab", p_leaving: false },
      { p_note_id: OTHER, p_session_id: "tab", p_leaving: false },
    ]);
    await rs.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(rpcCalls.filter((c) => c.fn === "notes_live_here_many")).toHaveLength(1);
    a.close();
    await rs.advanceTimersByTimeAsync(0);
    expect(rpcCalls.at(-1)).toEqual({
      fn: "notes_live_here",
      args: { p_note_id: NOTE, p_session_id: "tab", p_leaving: true },
    });
    b.close();
  });

  it("a rejoin starts over: a note refused so far is re-asked quickly again", async () => {
    rs.useFakeTimers();
    const { client, rpcCalls, opened } = fakeClient([null]);
    const live = joinNoteLive(
      client,
      { noteId: NOTE, selfUserId: "me", ...handlers().join },
      { earlyRetryMs: 50, heartbeatMs: HEARTBEAT_MS },
    );
    await rs.advanceTimersByTimeAsync(1000);
    // The quick tries are used up: the slow beat from here.
    const before = beats(rpcCalls).length;
    await rs.advanceTimersByTimeAsync(1000);
    expect(beats(rpcCalls)).toHaveLength(before);

    opened[0]!.channel.status?.("SUBSCRIBED");
    await rs.advanceTimersByTimeAsync(1000);
    expect(beats(rpcCalls)).toHaveLength(before * 2);
    live.close();
  });

  it("a call left hanging is given up, so the next beats still go out", async () => {
    rs.useFakeTimers();
    const { client, rpcCalls } = fakeClient(["me"]);
    const answer = client.rpc;
    let hang = true;
    client.rpc = (fn: string, args: any) => {
      if (!hang) return answer(fn, args);
      hang = false;
      return new Promise(() => {});
    };
    const { got, join } = handlers();
    const live = joinNoteLive(client, { noteId: NOTE, selfUserId: "me", ...join });
    await rs.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(beats(rpcCalls).length).toBeGreaterThan(0);
    expect(got.viewers.at(-1)).toEqual(["me"]);
    expect(got.pulls).toBe(1);
    live.close();
  });

  it("a note closed and reopened during a beat catches up on its own beat's answer", async () => {
    rs.useFakeTimers();
    const { client } = fakeClient(["me"]);
    const answer = client.rpc;
    const waiting: Array<() => void> = [];
    client.rpc = (fn: string, args: any) =>
      new Promise((resolve) => waiting.push(() => resolve(answer(fn, args))));
    const keep = joinNoteLive(client, { noteId: OTHER, selfUserId: "me", ...handlers().join });
    const first = joinNoteLive(client, { noteId: NOTE, selfUserId: "me", ...handlers().join });
    await rs.advanceTimersByTimeAsync(0);
    first.close();
    const { got, join } = handlers();
    const again = joinNoteLive(client, { noteId: NOTE, selfUserId: "me", ...join });
    // The beat from before the close, then the goodbye: neither lets it in.
    waiting.shift()!();
    await rs.advanceTimersByTimeAsync(0);
    waiting.shift()!();
    await rs.advanceTimersByTimeAsync(0);
    expect(got.pulls).toBe(0);
    waiting.shift()!();
    await rs.advanceTimersByTimeAsync(0);
    expect(got.pulls).toBe(1);
    again.close();
    keep.close();
  });
});

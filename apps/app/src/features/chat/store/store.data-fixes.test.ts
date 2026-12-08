// The chat store's data fixes (2026-12-08 audit, bugs-data #1–#8): a live
// update without its long body, the New pill on a first open, the send limit
// while the outbox drains, drafts across tabs, flushing on the way out,
// memory while Chat is closed, the read mark's echo and a failed first open.

import { afterEach, describe, expect, it } from "@rstest/core";

import type { ChatRuntime } from "../model";
import { missingFields } from "../realtime";
import { emptyMeta, memoryChatCopy, ownerKey } from "./device-copy";
import { onChatExit } from "./exit";
import { compareKeys, keyOf } from "./keys";
import { ChatStore, type ChatStoreOptions, MEMORY_KEEP } from "./store";
import { FakeChatServer, fakeLive, ME, member, settle, stampOf, uuid, WS } from "./testing";

const C = uuid(9001);
const D = uuid(9002);
const OWNER = ownerKey(ME, WS);

const stores: ChatStore[] = [];

function setup(
  opts: Partial<ChatStoreOptions> = {},
  shared?: { server: FakeChatServer; copy: ReturnType<typeof memoryChatCopy> },
) {
  const server = shared?.server ?? new FakeChatServer();
  const copy = shared?.copy ?? memoryChatCopy();
  const live = fakeLive();
  const transport: ChatRuntime = server.transport();
  const store = new ChatStore(transport, ME, WS, {
    copy,
    live,
    ...opts,
    timing: {
      persistMs: 0,
      markReadMs: 0,
      joinDebounceMs: 0,
      focusThrottleMs: 0,
      retryMs: 3_600_000,
      gapFillMs: 3_600_000,
      accessCheckMs: 3_600_000,
      ...opts.timing,
    },
  });
  stores.push(store);
  return { server, copy, live, store };
}

afterEach(() => {
  for (const s of stores.splice(0)) s.dispose({ persist: false });
});

async function opened(opts: Partial<ChatStoreOptions> = {}) {
  const env = setup(opts);
  env.server.addChannel(C, { isDefault: true });
  env.store.acquire();
  await env.store.ready();
  return env;
}

describe("#1 a live update without its long body", () => {
  it("the Realtime adapter names the columns an update left out", () => {
    const { body: _body, ...rest } = Object.fromEntries(
      ["id", "channel_id", "body", "reactions"].map((c) => [c, c]),
    );
    expect(missingFields(rest)).toContain("body");
    expect(missingFields(rest)).toContain("workspaceId");
    expect(missingFields(rest)).not.toContain("reactions");
  });

  it("keeps the held body when a reaction arrives without it", async () => {
    const { server, store, live, copy } = await opened();
    const long = server.post(uuid(1), C, { body: "x".repeat(6000) });
    await store.open(C);
    const reacted = server.change(long.id, { reactions: { "👍": [ME] } });
    live.emit({
      type: "message",
      row: { ...reacted, body: "" },
      insert: false,
      missing: ["body"],
    });
    await settle();
    const shown = store.getSnapshot().windows[C]!.rows.find((r) => r.id === long.id)!;
    expect(shown.body).toBe(long.body);
    expect(shown.reactions).toEqual({ "👍": [ME] });
    expect(server.calls.filter((c) => c === "message")).toHaveLength(0);
    // The device copy never holds a blank body either.
    expect((await copy.newest(OWNER, C, 51)).find((r) => r.id === long.id)?.body).toBe(long.body);
  });

  it("reads the row again when the held one is behind an edit it missed", async () => {
    const { server, store, live } = await opened();
    const long = server.post(uuid(1), C, { body: "first words" });
    await store.open(C);
    server.change(long.id, { body: "edited words", editedAt: server.now() });
    const reacted = server.change(long.id, { reactions: { "👍": [ME] } });
    live.emit({
      type: "message",
      row: { ...reacted, body: "" },
      insert: false,
      missing: ["body"],
    });
    await settle();
    const shown = store.getSnapshot().windows[C]!.rows.find((r) => r.id === long.id)!;
    expect(shown.body).toBe("edited words");
    expect(shown.reactions).toEqual({ "👍": [ME] });
  });

  it("a row held only on the device is read again, never written blank", async () => {
    const { server, store, live, copy } = await opened();
    server.addChannel(D);
    for (let i = 0; i < 70; i += 1) server.post(uuid(100 + i), C);
    const long = server.post(uuid(1), C, { body: "y".repeat(6000) });
    await store.open(C);
    await store.loadOlder(C);
    await store.open(D);
    await settle();
    // C left memory (only the device holds it now).
    expect(store.getSnapshot().windows[C]).toBeUndefined();
    const reacted = server.change(long.id, { reactions: { "👍": [ME] } });
    live.emit({
      type: "message",
      row: { ...reacted, body: "" },
      insert: false,
      missing: ["body"],
    });
    await settle();
    await store.persistNow();
    const saved = (await copy.newest(OWNER, C, 51)).find((r) => r.id === long.id);
    expect(saved?.body).toBe(long.body);
  });
});

describe("#2 the New pill on the first open on a device", () => {
  /** Where the timeline puts "New": above the first message after the mark. */
  const pillAbove = (store: ChatStore) => {
    const win = store.getSnapshot().windows[C]!;
    return win.rows.find((r) => compareKeys(win.newAfter!, keyOf(r)) < 0)?.id ?? null;
  };

  for (const byId of [true, false]) {
    it(`sits under the read message, not above it (mark ${byId ? "by message, a regression guard" : "by time only, the fix"})`, async () => {
      const { server, store } = setup();
      server.addChannel(C, { isDefault: true });
      const rows = Array.from({ length: 4 }, (_, i) => server.post(uuid(i + 1), C));
      const read = rows[3]!;
      server.memberOf.set(
        C,
        member(C, { lastReadAt: read.createdAt, lastReadId: byId ? read.id : null }),
      );
      // A first open here: nothing on the device, the page is on its way.
      store.acquire();
      await store.ready();
      await store.open(C);
      expect(pillAbove(store)).toBeNull();
    });
  }
});

describe("#3 the sending limit while the outbox drains", () => {
  it("pauses and goes on in order: nothing turns into Not sent", async () => {
    const { server, store, copy } = await opened({ timing: { sendLimitMs: 300 } });
    await store.open(C);
    server.offline = true;
    const sent = ["one", "two", "three", "four"].map((body) => store.send({ channelId: C, body }));
    await settle();
    // Back online, and the server's limit says "not now" after the first two.
    server.offline = false;
    const limit = { code: "PT429", message: "You're sending messages too quickly." };
    let n = 0;
    const transport = (store as unknown as { transport: ChatRuntime }).transport;
    const send = transport.send;
    transport.send = (args) => {
      n += 1;
      return n === 3 ? Promise.resolve({ data: null, error: limit }) : send(args);
    };
    window.dispatchEvent(new Event("online"));
    await settle(40);
    let rows = store.getSnapshot().windows[C]!.rows;
    expect(rows.filter((r) => r.sendState === "failed")).toEqual([]);
    expect(copy.metas.get(OWNER)?.outbox.map((e) => e.id)).toEqual(sent.slice(2));

    await new Promise((r) => setTimeout(r, 350));
    await settle(40);
    rows = store.getSnapshot().windows[C]!.rows;
    expect(rows.every((r) => !r.sendState)).toBe(true);
    const mine = [...server.rows.values()].filter((r) => r.authorId === ME);
    expect(mine.sort((a, b) => compareKeys(keyOf(a), keyOf(b))).map((r) => r.id)).toEqual(sent);
  });
});

describe("#8 a conversation whose first open failed offline", () => {
  it("loads once the network is back (the sync reads it again)", async () => {
    const { server, store } = await opened();
    for (let i = 0; i < 5; i += 1) server.post(uuid(i + 1), C);
    server.offline = true;
    await store.open(C);
    expect(store.getSnapshot().windows[C]!.loaded).toBe(false);
    server.offline = false;
    window.dispatchEvent(new Event("online"));
    await settle(40);
    const win = store.getSnapshot().windows[C]!;
    expect(win.loaded).toBe(true);
    expect(win.rows).toHaveLength(5);
  });

  it("loads once the network is back after a boot that failed too", async () => {
    const { server, store, copy } = setup();
    server.addChannel(C, { isDefault: true });
    for (let i = 0; i < 5; i += 1) server.post(uuid(i + 1), C);
    // A past session left the sidebar on the device.
    await copy.updateMeta(OWNER, () => ({
      ...emptyMeta(),
      channels: [server.channels.get(C)!],
      mine: [member(C)],
      cursor: stampOf(server.clock),
    }));
    server.offline = true;
    store.acquire();
    await settle();
    await store.open(C);
    expect(store.getSnapshot().windows[C]!.loaded).toBe(false);
    server.offline = false;
    window.dispatchEvent(new Event("online"));
    await settle(60);
    expect(store.getSnapshot().windows[C]!.loaded).toBe(true);
    expect(store.getSnapshot().windows[C]!.rows).toHaveLength(5);
  });
});

describe("#4 drafts in two tabs", () => {
  async function twoTabs() {
    const a = setup();
    a.server.addChannel(C, { isDefault: true });
    a.server.addChannel(D);
    await a.copy.updateMeta(OWNER, () => ({ ...emptyMeta(), drafts: { [`${C}:`]: "old" } }));
    const b = setup({}, { server: a.server, copy: a.copy });
    a.store.acquire();
    b.store.acquire();
    await a.store.ready();
    await b.store.ready();
    return { a: a.store, b: b.store, copy: a.copy };
  }

  it("one tab's stale draft doesn't overwrite the other's newer one", async () => {
    const { a, b, copy } = await twoTabs();
    b.setDraft(C, null, "old and more");
    await b.persistNow();
    // Tab A writes its copy for something else.
    a.setDraft(D, null, "elsewhere");
    await a.persistNow();
    expect(copy.metas.get(OWNER)?.drafts).toEqual({
      [`${C}:`]: "old and more",
      [`${D}:`]: "elsewhere",
    });
  });

  it("a draft sent in one tab doesn't come back from the other", async () => {
    const { a, b, copy } = await twoTabs();
    b.setDraft(C, null, "");
    await b.persistNow();
    a.setDraft(D, null, "elsewhere");
    await a.persistNow();
    expect(copy.metas.get(OWNER)?.drafts).toEqual({ [`${D}:`]: "elsewhere" });
  });

  it("a tab that changed a draft once doesn't keep overwriting the other's later edits", async () => {
    const { a, b, copy } = await twoTabs();
    a.setDraft(C, null, "from a");
    await a.persistNow();
    b.setDraft(C, null, "from b, later");
    await b.persistNow();
    a.setDraft(D, null, "elsewhere");
    await a.persistNow();
    expect(copy.metas.get(OWNER)?.drafts[`${C}:`]).toBe("from b, later");
    // And it reads the other tab's draft when it opens the composer again.
    expect(a.draft(C)).toBe("from b, later");
  });
});

describe("#6 memory while Chat is closed", () => {
  it("closing Chat keeps at most a page of each conversation in memory", async () => {
    const { server, store } = await opened();
    for (let i = 0; i < 70; i += 1) server.post(uuid(100 + i), C);
    await store.open(C);
    await store.loadOlder(C);
    expect(store.getSnapshot().windows[C]!.rows.length).toBeGreaterThan(MEMORY_KEEP);
    store.close();
    expect(store.getSnapshot().windows[C]?.rows.length ?? 0).toBeLessThanOrEqual(MEMORY_KEEP);
  });

  it("live messages that arrive while it is closed don't pile up", async () => {
    const { server, store, live } = await opened();
    await store.open(C);
    store.close();
    for (let i = 0; i < 120; i += 1) {
      live.emit({ type: "message", row: server.post(uuid(200 + i), C), insert: true });
    }
    expect(store.getSnapshot().windows[C]?.rows.length ?? 0).toBeLessThanOrEqual(MEMORY_KEEP);
  });

  it("a delta while it is closed trims too", async () => {
    const { server, store, live } = await opened();
    await store.open(C);
    store.close();
    for (let i = 0; i < 120; i += 1) server.post(uuid(400 + i), C);
    live.emit({ type: "joined", source: "messages" });
    await settle(40);
    expect(store.getSnapshot().windows[C]?.rows.length ?? 0).toBeLessThanOrEqual(MEMORY_KEEP);
  });
});

describe("#7 the echo of your own read mark", () => {
  const recount = () => new Promise((r) => setTimeout(r, 450));

  it("an older echo doesn't move the mark or the badge back while yours is on its way", async () => {
    const { server, store, live } = await opened();
    const rows = Array.from({ length: 10 }, (_, i) => server.post(uuid(i + 1), C));
    await store.open(C);
    const m5 = rows[4]!;
    const echo = (m: (typeof rows)[number]) =>
      live.emit({
        type: "member",
        member: member(C, { lastReadId: m.id, lastReadAt: m.createdAt }),
      });

    store.markSeen(C, m5.id);
    await settle();
    expect(server.marks.at(-1)?.messageId).toBe(m5.id);
    const release = server.holdNext("markRead");
    store.markSeen(C, rows[9]!.id);
    await settle();
    // The server still counts from m5 when it is asked now.
    server.counts = [{ channelId: C, unread: 5, mentions: 0, addressed: 0, catchup: 0 }];
    echo(m5);
    await recount();
    expect(store.getSnapshot().mine[C]?.lastReadId).toBe(rows[9]!.id);
    expect(store.getSnapshot().unread[C]?.unread ?? 0).toBe(0);

    // Yours lands and echoes: after that, a mark moved back elsewhere (mark unread) lands.
    server.counts = [];
    release();
    await settle();
    echo(rows[9]!);
    echo(rows[2]!);
    expect(store.getSnapshot().mine[C]?.lastReadId).toBe(rows[2]!.id);
  });
});

describe("#5 closing the tab right after typing or reading", () => {
  const slow = { timing: { persistMs: 60_000, markReadMs: 60_000 } };

  it("the composer's pending draft and the copy are written when the page hides", async () => {
    const { store, copy } = await opened(slow);
    // A composer whose 400 ms wait hasn't run yet.
    let pending: string | null = "half a thought";
    const stop = onChatExit(() => {
      if (pending !== null) store.setDraft(C, null, pending);
      pending = null;
    });
    window.dispatchEvent(new Event("pagehide"));
    stop();
    await settle();
    expect(copy.metas.get(OWNER)?.drafts).toEqual({ [`${C}:`]: "half a thought" });
  });

  it("read marks leave at once on requests that outlive the page", async () => {
    const { server, store } = await opened(slow);
    const rows = Array.from({ length: 3 }, (_, i) => server.post(uuid(i + 1), C));
    await store.open(C);
    const sent: { channelId: string; messageId: string }[][] = [];
    (store.transport as ChatRuntime).markReadOnExit = (marks) => {
      sent.push(marks);
      return true;
    };
    store.markSeen(C, rows[2]!.id);
    window.dispatchEvent(new Event("pagehide"));
    // Started in the handler itself: nothing awaited first.
    expect(sent).toEqual([[{ channelId: C, messageId: rows[2]!.id }]]);
    await settle();
    // Not sent a second time the ordinary way.
    expect(server.marks).toEqual([]);
  });

  it("hiding the tab writes the draft but leaves the marks to their ordinary send", async () => {
    const { server, store, copy } = await opened(slow);
    const rows = Array.from({ length: 3 }, (_, i) => server.post(uuid(i + 1), C));
    await store.open(C);
    let exits = 0;
    (store.transport as ChatRuntime).markReadOnExit = () => {
      exits += 1;
      return true;
    };
    store.markSeen(C, rows[2]!.id);
    store.setDraft(C, null, "typed before switching");
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
    } finally {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
    await settle();
    expect(copy.metas.get(OWNER)?.drafts).toEqual({ [`${C}:`]: "typed before switching" });
    expect(exits).toBe(0);
  });

  it("without a way out (no session held) the marks go the ordinary way", async () => {
    const { server, store } = await opened(slow);
    const rows = Array.from({ length: 3 }, (_, i) => server.post(uuid(i + 1), C));
    await store.open(C);
    (store.transport as ChatRuntime).markReadOnExit = () => false;
    store.markSeen(C, rows[2]!.id);
    window.dispatchEvent(new Event("pagehide"));
    await settle();
    expect(server.marks).toEqual([{ channelId: C, messageId: rows[2]!.id }]);
  });
});

describe("the D.I. room's quiet rule in the badge", () => {
  const ROOM = uuid(9201);

  async function room(level: "mentions" | "all") {
    const env = setup();
    env.server.addChannel(ROOM, { isDefault: true, anwRoom: true });
    env.server.memberOf.set(ROOM, member(ROOM, { notifyLevel: level }));
    env.store.acquire();
    await env.store.ready();
    await env.store.open(ROOM);
    const mine = env.server.post(uuid(1), ROOM, { authorId: ME });
    env.live.emit({ type: "message", row: mine, insert: true });
    env.live.emit({
      type: "message",
      row: env.server.post(uuid(2), ROOM, { mentionsEveryone: true }),
      insert: true,
    });
    env.live.emit({
      type: "message",
      row: env.server.post(uuid(3), ROOM, { parentId: mine.id, replyToId: mine.id }),
      insert: true,
    });
    env.live.emit({
      type: "message",
      row: env.server.post(uuid(4), ROOM, { mentionedUserIds: [ME] }),
      insert: true,
    });
    return env.store.getSnapshot().unread[ROOM]!;
  }

  it("@everyone and chain replies stay quiet below All; a direct @mention still counts", async () => {
    expect(await room("mentions")).toMatchObject({ unread: 3, mentions: 1, addressed: 1 });
  });

  it("on All every message is addressed and @everyone is a mention", async () => {
    expect(await room("all")).toMatchObject({ unread: 3, mentions: 2, addressed: 3 });
  });
});

describe("leaving a conversation", () => {
  const recount = () => new Promise((r) => setTimeout(r, 450));
  const openItem = { channelId: C, unread: 0, mentions: 0, addressed: 0, catchup: 1 };

  it("recounts, so its open Catch up items stay in the badge (live)", async () => {
    const { server, store, live } = await opened();
    server.counts = [openItem];
    live.emit({ type: "member-left", channelId: C });
    expect(store.getSnapshot().unread[C]).toBeUndefined();
    await recount();
    expect(store.getSnapshot().unread[C]?.catchup).toBe(1);
  });

  it("recounts after Leave here too", async () => {
    const { server, store } = await opened();
    (store.transport as ChatRuntime).leave = async () => undefined;
    server.counts = [openItem];
    await store.leave(C);
    await recount();
    expect(store.getSnapshot().unread[C]?.catchup).toBe(1);
  });
});

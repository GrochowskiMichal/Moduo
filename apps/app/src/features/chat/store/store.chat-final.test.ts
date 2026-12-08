// The chat store's part of the chat final pass (2026-12-08): sending clears
// the "New" pill (call 3), Esc's "mark read" (call 16), and two review
// findings: a live update without its body for a conversation the store
// doesn't hold still reaches the message listeners, and a failed device
// write never brings back an older draft.

import { afterEach, describe, expect, it } from "@rstest/core";

import type { ChatMessage, ChatRuntime } from "../model";
import { emptyMeta, memoryChatCopy, ownerKey } from "./device-copy";
import { compareKeys, keyOf } from "./keys";
import { ChatStore, type ChatStoreOptions } from "./store";
import { FakeChatServer, fakeLive, ME, settle, uuid, WS, YOU } from "./testing";

const C = uuid(9101);
const D = uuid(9102);
const OWNER = ownerKey(ME, WS);
const stores: ChatStore[] = [];

function setup(opts: Partial<ChatStoreOptions> = {}) {
  const server = new FakeChatServer();
  const copy = memoryChatCopy();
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

async function opened() {
  const env = setup();
  env.server.addChannel(C, { isDefault: true });
  env.server.addChannel(D);
  env.store.acquire();
  await env.store.ready();
  return env;
}

describe("sending clears the New pill (call 3)", () => {
  it("the pill's mark moves past everything held when you send", async () => {
    const { server, store } = await opened();
    const rows = Array.from({ length: 4 }, (_, i) =>
      server.post(uuid(i + 1), C, { authorId: YOU }),
    );
    await store.open(C);
    // Opened unread from the first: the pill sits after it.
    const before = store.getSnapshot().windows[C]!.newAfter;
    expect(before && compareKeys(before, keyOf(rows[3]!)) < 0).toBe(true);
    store.send({ channelId: C, body: "on it" });
    const after = store.getSnapshot().windows[C]!.newAfter!;
    expect(compareKeys(after, keyOf(rows[3]!))).toBe(0);
  });
});

describe("Esc marks the conversation read (call 16)", () => {
  it("the read mark goes to the newest message held", async () => {
    const { server, store } = await opened();
    const rows = Array.from({ length: 3 }, (_, i) =>
      server.post(uuid(i + 1), C, { authorId: YOU }),
    );
    await store.open(C);
    store.markAllRead(C);
    await settle();
    expect(store.getSnapshot().mine[C]?.lastReadId).toBe(rows[2]!.id);
    // The pill clears with it.
    expect(compareKeys(store.getSnapshot().windows[C]!.newAfter!, keyOf(rows[2]!))).toBe(0);
  });
});

describe("a live update without its body, in a conversation not held", () => {
  it("the message listeners still hear the row, read again", async () => {
    const { server, store, live } = await opened();
    const proposal = server.post(uuid(1), D, { body: "z".repeat(6000), anwRefType: "proposal" });
    await store.open(C);
    expect(store.holds(D)).toBe(false);
    const heard: (ChatMessage | null)[] = [];
    store.onLiveMessage((row) => heard.push(row));
    const changed = server.change(proposal.id, { anwState: "approved" });
    live.emit({ type: "message", row: { ...changed, body: "" }, insert: false, missing: ["body"] });
    await settle();
    expect(heard).toHaveLength(1);
    expect(heard[0]?.id).toBe(proposal.id);
    expect(heard[0]?.anwState).toBe("approved");
    // Not kept: the store doesn't hold that conversation.
    expect(store.getSnapshot().windows[D]).toBeUndefined();
  });
});

describe("a failed device write keeps the changed drafts", () => {
  it("an older stored draft doesn't come back after a write that failed", async () => {
    const { copy, store } = await opened();
    await copy.updateMeta(OWNER, () => ({ ...emptyMeta(), drafts: { [`${C}:`]: "old" } }));
    const real = copy.updateMeta.bind(copy);
    let fail = true;
    copy.updateMeta = async (owner, next) => {
      if (fail) {
        next(copy.metas.get(OWNER) ?? null);
        return false;
      }
      return real(owner, next);
    };
    store.setDraft(C, null, "newer");
    await store.persistNow();
    fail = false;
    // The next write (for anything) mustn't take the stored "old" over "newer".
    store.setDraft(D, null, "elsewhere");
    await store.persistNow();
    expect(store.draft(C)).toBe("newer");
    expect(copy.metas.get(OWNER)?.drafts[`${C}:`]).toBe("newer");
  });
});

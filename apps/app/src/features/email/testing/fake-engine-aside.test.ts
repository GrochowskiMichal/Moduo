// MV4-6: Set aside on the fixture engine (Assumption 8's stand-in): a place of its own,
// one place at a time, undoable, and its lab states (empty, 25 long, a waiting reply).

import { describe, expect, it } from "@rstest/core";

import { type MailView, mailViewKey } from "@/lib/runtime.types.mail-engine";

import { createFakeMailEngine } from "./fake-engine";
import { V4_NOW_MS, V4_SET_ASIDE_IDS } from "./v4-fixture";

const INBOX: MailView = { kind: "unified", role: "inbox" };
const ASIDE: MailView = { kind: "set_aside" };
const ARCHIVE: MailView = { kind: "unified", role: "archive" };

type Engine = ReturnType<typeof createFakeMailEngine>;

async function ids(engine: Engine, view: MailView) {
  const page = await engine.listThreads({ view, limit: 100 });
  return page.rows.map((r) => r.threadId);
}

describe("Set aside on the fixture engine (MV4-6)", () => {
  it("lists the frame's three, newest first, set aside on Monday", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    expect(await ids(engine, ASIDE)).toEqual([...V4_SET_ASIDE_IDS]);
    const page = await engine.listThreads({ view: ASIDE, limit: 10 });
    const monday = new Date(page.rows[0]!.setAsideAtMs!);
    expect(monday.getDay()).toBe(1);
    expect(mailViewKey(ASIDE)).toBe("set_aside");
  });

  it("only the v4 world has the verb (the real engine hasn't it yet)", () => {
    expect(createFakeMailEngine().setAside).toBeUndefined();
    expect(createFakeMailEngine({ scenario: ["v4"] }).setAside).toBeTypeOf("function");
  });

  it("takes an email out of the Inbox without a date, and Undo puts it back", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
    const { opIds } = await engine.setAside!({ threadIds: ["v4:t2"], on: true });
    expect(await ids(engine, INBOX)).not.toContain("v4:t2");
    expect(await ids(engine, ASIDE)).toContain("v4:t2");
    const row = (await engine.getThread("v4:t2"))!.row;
    expect(row.setAsideAtMs).toBe(V4_NOW_MS);
    expect(row.snoozedUntilMs).toBeNull();
    await engine.undoOp(opIds[0]!);
    expect(await ids(engine, INBOX)).toContain("v4:t2");
    expect(await ids(engine, ASIDE)).not.toContain("v4:t2");
  });

  it("one place at a time: a snoozed email leaves Snoozed; Done leaves Set aside for Archive", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    const [snoozed] = await ids(engine, { kind: "snoozed" });
    await engine.setAside!({ threadIds: [snoozed!], on: true });
    expect(await ids(engine, { kind: "snoozed" })).not.toContain(snoozed);
    expect(await ids(engine, ASIDE)).toContain(snoozed);

    const { opIds } = await engine.applyOp({ kind: "done", threadIds: ["v4:a1"] });
    expect(await ids(engine, ASIDE)).not.toContain("v4:a1");
    expect(await ids(engine, ARCHIVE)).toContain("v4:a1");
    // Undoing the Done brings the card back to Set aside, not to the Inbox.
    await engine.undoOp(opIds[0]!);
    expect(await ids(engine, ASIDE)).toContain("v4:a1");
    expect(await ids(engine, INBOX)).not.toContain("v4:a1");
  });

  it("back to the Inbox (`on: false`)", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    await engine.setAside!({ threadIds: ["v4:a2"], on: false });
    expect(await ids(engine, INBOX)).toContain("v4:a2");
    expect(await ids(engine, ASIDE)).toEqual(["v4:a1", "v4:a3"]);
  });

  it("set-aside conversations count toward no Inbox number", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    const before = (await engine.counts()).byViewKey[mailViewKey(INBOX)] ?? 0;
    const [unread] = (await engine.listThreads({ view: INBOX, limit: 100 })).rows.filter(
      (r) => r.unread,
    );
    await engine.setAside!({ threadIds: [unread!.threadId], on: true });
    expect((await engine.counts()).byViewKey[mailViewKey(INBOX)]).toBe(before - 1);
  });

  it("lab states: nothing set aside, 25 set aside, Sam's reply waiting offline", async () => {
    const empty = createFakeMailEngine({ scenario: ["v4", "asideEmpty"] });
    expect(await ids(empty, ASIDE)).toEqual([]);
    const long = createFakeMailEngine({ scenario: ["v4", "asideLong"] });
    const all = await ids(long, ASIDE);
    expect(all).toHaveLength(25);
    expect(all.slice(0, 5)).toEqual(["v4:a1", "v4:a2", "v4:a3", "v4:a4", "v4:a5"]);
    expect(await ids(long, INBOX)).not.toContain("v4:a4");
    const offline = createFakeMailEngine({ scenario: ["v4", "offline"] });
    const sam = (await offline.listThreads({ view: ASIDE, limit: 5 })).rows[0]!;
    expect(sam.outboxState).toBe("pending");
  });
});

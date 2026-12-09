// Mail's notifications from the app-wide controller: a burst of new mail becomes one
// notice past three (S26), and with Mail v4 on, snoozes that came back while you were
// away notify each conversation, never as a catch-up digest (call 20 c, S23).
import { describe, expect, it } from "@rstest/core";

import { createMailStore } from "../store/mail-store";
import { createFakeMailEngine } from "../testing/fake-engine";
import { FIXTURE_NOW_MS, type FixtureMessage, generateFixture } from "../testing/fixture";
import { DEFAULT_MAIL_BEHAVIOR } from "./behavior";
import { createMailController } from "./controller";

const HOUR = 3_600_000;
const inbox = { kind: "unified", role: "inbox" } as const;
const flush = () => new Promise((r) => setTimeout(r, 0));

type Note = { title: string; body: string; threadId?: string };

function setup(opts: { v4?: boolean; launchMs?: number; t?: number } = {}) {
  let t = opts.t ?? FIXTURE_NOW_MS;
  const engine = createFakeMailEngine({
    fixture: generateFixture({ messages: 300 }),
    now: () => t,
  });
  const store = createMailStore();
  const notes: Note[] = [];
  const make = (launchMs: number) =>
    createMailController({
      engine,
      store,
      behavior: { ...DEFAULT_MAIL_BEHAVIOR, notifyPersonal: true },
      now: () => t,
      launchMs,
      notify: (title, body, threadId) => notes.push({ title, body, threadId }),
      sweepMs: 600_000,
      v4: () => opts.v4 ?? false,
    });
  return { engine, store, notes, make, advance: (ms: number) => (t += ms), at: () => t };
}

function message(n: number): FixtureMessage {
  return {
    id: `burst${n}`,
    accountId: "acc-work",
    mailboxRole: "inbox",
    threadId: `burst:${n}`,
    messageId: `<burst${n}@fixture.moduo.test>`,
    inReplyTo: null,
    fromName: `Sender ${n}`,
    fromEmail: `sender${n}@harbour.example`,
    to: ["me@fixture.moduo.test"],
    subject: `Question ${n}`,
    snippet: "snippet",
    bodyText: "body",
    dateMs: FIXTURE_NOW_MS + n,
    flags: 0,
    listUnsubscribe: null,
    precedence: null,
    autoSubmitted: null,
    attachmentNames: [],
    hasInvite: false,
  };
}

async function accountOf(engine: ReturnType<typeof createFakeMailEngine>) {
  return (await engine.listAccounts())[0]!.id;
}

describe("new mail notifications (S26)", () => {
  it("three new conversations notify one by one, each opening its own", async () => {
    const s = setup();
    const c = s.make(s.at());
    await c.start();
    const account = await accountOf(s.engine);
    s.notes.length = 0;
    const ids: string[] = [];
    for (let n = 1; n <= 3; n++) {
      s.engine.deliver({ ...message(n), accountId: account });
      ids.push(`burst:${n}`);
    }
    await flush();
    await flush();
    expect(s.notes.map((n) => n.threadId)).toEqual(ids);
    c.stop();
  });

  it("with Mail v4 on, more than three at once send one notice that counts them", async () => {
    const s = setup({ v4: true });
    const c = s.make(s.at());
    await c.start();
    const account = await accountOf(s.engine);
    s.notes.length = 0;
    const msgs = Array.from({ length: 5 }, (_, i) => ({ ...message(i + 1), accountId: account }));
    for (const m of msgs) s.engine.deliver(m);
    // The engine reports one sync's new mail as one event.
    s.engine.emitEvent({
      kind: "new_mail",
      accountId: account,
      threadIds: msgs.map((m) => m.threadId),
    });
    await flush();
    await flush();
    const batch = s.notes.filter((n) => !n.threadId);
    expect(batch).toEqual([{ title: "5 new emails", body: "", threadId: undefined }]);
    c.stop();
  });
  it("with v4 off, today's Mail still notifies each conversation", async () => {
    const s = setup();
    const c = s.make(s.at());
    await c.start();
    const account = await accountOf(s.engine);
    s.notes.length = 0;
    const msgs = Array.from({ length: 5 }, (_, i) => ({ ...message(i + 1), accountId: account }));
    for (const m of msgs) s.engine.deliver(m);
    s.engine.emitEvent({
      kind: "new_mail",
      accountId: account,
      threadIds: msgs.map((m) => m.threadId),
    });
    await flush();
    await flush();
    expect(s.notes.some((n) => n.title === "5 new emails")).toBe(false);
    c.stop();
  });
});

describe("snoozes back while you were away (S23)", () => {
  async function snoozedAway(count: number, v4: boolean) {
    const s = setup({ v4 });
    const ids = (await s.engine.listThreads({ view: inbox, limit: count })).rows.map(
      (r) => r.threadId,
    );
    await s.engine.applyOp({
      kind: "snooze",
      threadIds: ids,
      args: { untilMs: s.at() + HOUR },
    });
    s.advance(2 * HOUR);
    const c = s.make(s.at());
    await c.start();
    c.stop();
    return { notes: s.notes, ids };
  }

  it("with Mail v4 on, each returned conversation notifies with its id, no digest", async () => {
    const { notes, ids } = await snoozedAway(2, true);
    expect(notes.some((n) => n.body === "while you were away")).toBe(false);
    const back = notes.filter((n) => n.title === "Snoozed email back");
    expect(back.map((n) => n.threadId).sort()).toEqual([...ids].sort());
  });

  it("with Mail v4 on, more than three come back as one notice", async () => {
    const { notes } = await snoozedAway(5, true);
    expect(notes.some((n) => n.body === "while you were away")).toBe(false);
    expect(notes.filter((n) => n.title === "Snoozed email back")).toEqual([]);
    expect(notes.filter((n) => n.title === "5 emails came back")).toEqual([
      { title: "5 emails came back", body: "", threadId: undefined },
    ]);
  });

  it("today's Mail keeps its away announcement", async () => {
    const { notes } = await snoozedAway(2, false);
    expect(notes.some((n) => n.body === "while you were away")).toBe(true);
  });
});

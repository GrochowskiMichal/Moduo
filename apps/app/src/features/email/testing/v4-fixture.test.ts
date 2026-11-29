// MV4-2a: the `v4` fixture scenario serves the final prototype's world (v4-fixture.ts),
// and leaves the reference mailbox and its scenarios exactly as they were.

import { describe, expect, it } from "@rstest/core";

import { type MailView, mailViewKey } from "@/lib/runtime.types.mail-engine";

import { createFakeMailEngine, isMailFixtureScenario } from "./fake-engine";
import { FIXTURE_ACCOUNTS, generateFixture } from "./fixture";
import { fixtureSettingsItems } from "./fixture-settings";
import {
  V4_INBOX_IDS,
  V4_LONG_SUBJECT_ROW,
  V4_NOW_MS,
  V4_SET_ASIDE_IDS,
  v4Extras,
  v4Outbox,
} from "./v4-fixture";

const INBOX: MailView = { kind: "unified", role: "inbox" };

async function ids(
  engine: ReturnType<typeof createFakeMailEngine>,
  view: MailView,
  tab?: "personal" | "notifications" | "newsletters",
) {
  const page = await engine.listThreads({ view, tab: tab ? { kind: tab } : null, limit: 100 });
  return page.rows.map((r) => r.threadId);
}

/** FNV-1a over the JSON: a change anywhere in the generated mailbox moves it. */
function fingerprint(value: unknown): string {
  let h = 0x811c9dc5;
  const s = JSON.stringify(value);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

describe("the v4 scenario", () => {
  it("is a fixture scenario name", () => {
    expect(isMailFixtureScenario("v4")).toBe(true);
  });

  it("serves the two drawn accounts, synced a minute ago, on the prototype's clock", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    const accounts = await engine.listAccounts();
    expect(accounts.map((a) => [a.displayName, a.address, a.provider])).toEqual([
      ["Northwind Studio", "maciej@northwind.studio", "google_workspace"],
      ["Home", "maciej.g@mailbox.example", "icloud"],
    ]);
    expect(accounts.every((a) => a.lastSyncedMs === V4_NOW_MS - 60_000)).toBe(true);
  });

  it("holds exactly #default's twelve conversations in the inbox, in #simple's order", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    expect(await ids(engine, INBOX)).toEqual([...V4_INBOX_IDS]);
    expect(await ids(engine, INBOX, "personal")).toEqual([
      "v4:t1",
      "v4:t2",
      "v4:t3",
      "v4:t4",
      "v4:t7",
      "v4:t5",
      "v4:t6",
    ]);
    expect(await ids(engine, INBOX, "notifications")).toEqual(["v4:n1", "v4:n2", "v4:n3", "v4:n4"]);
    expect(await ids(engine, INBOX, "newsletters")).toEqual(["v4:r1"]);
  });

  it("draws each row as #default does", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    const { rows } = await engine.listThreads({ view: INBOX, tab: { kind: "personal" }, limit: 9 });
    const at = (ms: number) => {
      const d = new Date(ms);
      return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
    };
    expect(rows.map((r) => [r.senders.at(-1)?.name, r.messageCount, r.unread, r.subject])).toEqual([
      ["Ana Ruiz", 4, false, "Spring campaign: hero photos and the launch date"],
      ["Sam Oduya", 1, true, "Can we meet next week about the rebrand?"],
      ["Priya Raman", 1, true, "Invitation: Lumen kickoff, Thu 27 Nov at 14:00"],
      ["Dana Whitfield", 6, false, "Proposal for Q1 retainer"],
      ["Inês Duarte", 3, true, "Saturday climbing: still on?"],
      ["Marco Bellini", 1, false, "Invoice 2026-114 for the Fjordline shoot"],
      ["Lena Park", 2, false, "Friday: the hiring plan"],
    ]);
    expect(rows.slice(0, 5).map((r) => at(r.lastDateMs))).toEqual([
      "10:42",
      "10:15",
      "9:58",
      "9:12",
      "8:40",
    ]);
    expect(new Date(rows[5]!.lastDateMs).getDay()).toBe(1); // "Mon"
    expect(rows.find((r) => r.threadId === "v4:t3")?.hasInvite).toBe(true);
    expect(rows.find((r) => r.threadId === "v4:t5")?.hasAttachments).toBe(true);
    expect(rows.filter((r) => r.hasAttachments).map((r) => r.threadId)).toEqual(["v4:t5"]);
    expect(rows.find((r) => r.threadId === "v4:t7")?.accountId).toBe("acc-home");
  });

  it("agrees with every count the frames draw", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    const { byViewKey, badge } = await engine.counts();
    const n = (tab?: "personal" | "notifications" | "newsletters") =>
      byViewKey[mailViewKey(INBOX, tab ? { kind: tab } : undefined)] ?? 0;
    expect([n(), n("personal"), n("notifications"), n("newsletters")]).toEqual([6, 3, 2, 1]);
    expect(badge).toBe(3);
    const inboxUnread = async (accountId: string) =>
      (await engine.listMailboxes(accountId)).find((b) => b.role === "inbox")?.unread;
    expect(await inboxUnread("acc-northwind")).toBe(4);
    expect(await inboxUnread("acc-home")).toBe(2);
    const drafts = (await engine.listMailboxes("acc-northwind")).find((b) => b.role === "drafts");
    expect(drafts?.total).toBe(2);
    expect(await ids(engine, { kind: "snoozed" })).toEqual(["v4:s1", "v4:s2"]);
    // Every armed follow-up, due first (2a:places-follow, MV4-9).
    expect(await ids(engine, { kind: "followups" })).toEqual(["v4:f1", "v4:f2"]);
    expect(await ids(engine, { kind: "new_senders" })).toEqual(["v4:j1"]);
  });

  it("keeps Set aside, Snoozed, Drafts and Sent as their own conversations", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    const inbox = new Set(await ids(engine, INBOX));
    for (const id of V4_SET_ASIDE_IDS) {
      expect(inbox.has(id)).toBe(false);
      expect(await engine.getThread(id)).not.toBeNull();
    }
    expect(await ids(engine, { kind: "unified", role: "drafts" })).toEqual(["v4:d2", "v4:d1"]);
    expect(await ids(engine, { kind: "unified", role: "sent" })).toContain("v4:se1");
  });

  it("opens the 30-message conversation from 7 people, folded under #reader-long", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    const thread = await engine.getThread("v4:x1");
    expect(thread?.messages).toHaveLength(30);
    expect(new Set(thread?.messages.map((m) => m.from.email)).size).toBe(7);
    const last = thread!.messages.at(-1)!;
    expect(last.from.name).toBe("Dana Whitfield");
    expect(last.cc.map((c) => c.name)[0]).toBe("Alexandra Konstantinidou-Whitfield");
    expect(last.cc).toHaveLength(6);
    expect(await ids(engine, { kind: "unified", role: "archive" })).toContain("v4:x1");
  });

  it("reads the reader frames' messages: #reader, #finished, #newsletter, #invite", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"] });
    const t1 = await engine.getThread("v4:t1");
    expect(t1?.messages.at(-1)?.text?.startsWith("Hi both,")).toBe(true);
    expect(t1?.messages.at(-1)?.cc).toEqual([
      { name: "Tomasz Nowak", email: "tomasz@northwind.studio" },
    ]);
    const t4 = await engine.getThread("v4:t4");
    expect(t4?.messages.at(-1)?.text).toContain("Can we add a third review round?");
    const r1 = await engine.getThread("v4:r1");
    expect(r1?.messages[0]?.html).toContain("The quiet power of a good brief");
    expect(r1?.messages[0]?.trackerCount).toBe(2);
    expect(r1?.messages[0]?.listUnsubscribe).toBeTruthy();
    const t3 = await engine.getThread("v4:t3");
    expect(t3?.messages[0]?.hasInvite).toBe(true);
    const t5 = await engine.getThread("v4:t5");
    expect(t5?.messages[0]?.attachments[0]).toMatchObject({
      filename: "Invoice-2026-114.pdf",
      size: 240 * 1024,
    });
  });

  it("lands the drawn times on the engine clock's own day", async () => {
    const saturday = new Date(2026, 10, 28, 8, 30).getTime();
    const engine = createFakeMailEngine({ scenario: ["v4"], now: () => saturday });
    const t1 = (await engine.listThreads({ view: INBOX, limit: 1 })).rows[0]!;
    const d = new Date(t1.lastDateMs);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([
      2026, 10, 28, 10, 42,
    ]);
    // "No reply, due today" is due from the start of the day.
    const due = (await engine.listThreads({ view: { kind: "followups" }, limit: 10 })).rows;
    expect(due.filter((r) => (r.followUpAtMs ?? 0) <= saturday).map((r) => r.threadId)).toEqual([
      "v4:f1",
    ]);
  });

  it("names a real conversation for every stand-in it keeps beside the engine", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4", "outbox"] });
    const extras = v4Extras(V4_NOW_MS);
    const outbox = new Set(await ids(engine, { kind: "outbox" }));
    for (const id of Object.keys(extras)) {
      if (id.startsWith("outbox:")) expect(outbox.has(id)).toBe(true);
      else expect(await engine.getThread(id)).not.toBeNull();
    }
    expect(extras["v4:t1"]?.task?.title).toBe("Send two harbour crops to Ana");
    expect(extras["v4:t1"]?.task?.due).toBe("2025-11-28");
    expect(extras["v4:t4"]?.assignedTo).toBe("tom");
    expect(extras["v4:t4"]?.task?.doneBy).toBe("tom");
    expect(extras["v4:d1"]?.agentDraft).toBe(true);
    // The agent's draft answers Sam's conversation (MV4-11's queue marks both rows).
    expect(await engine.getThread("v4:t2")).not.toBeNull();
  });

  it("queues #outbox's two scheduled replies beside `outbox`", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4", "outbox"] });
    const { rows } = await engine.listThreads({ view: { kind: "outbox" }, limit: 10 });
    expect(rows.map((r) => [r.subject, r.senders[0]?.name]).sort()).toEqual([
      ["Re: Invoice 2026-114 for the Fjordline shoot", "Marco Bellini"],
      ["Re: Spring campaign: hero photos and the launch date", "Ana Ruiz"],
    ]);
    expect(
      v4Outbox(V4_NOW_MS)
        .map((o) => o.threadId)
        .sort(),
    ).toEqual(rows.map((r) => r.threadId).sort());
  });

  it("breaks Northwind Studio for `error` and `reconnect`, and lets Inês wait for `newSenders`", async () => {
    const error = await createFakeMailEngine({ scenario: ["v4", "error"] }).listAccounts();
    expect(error.find((a) => a.id === "acc-northwind")?.syncState).toBe("error");
    const reconnect = await createFakeMailEngine({ scenario: ["v4", "reconnect"] }).listAccounts();
    expect(reconnect.find((a) => a.id === "acc-northwind")?.syncState).toBe("reconnect");
    const screener = createFakeMailEngine({ scenario: ["v4", "newSenders"] });
    expect(await ids(screener, { kind: "new_senders" })).toEqual(["v4:j1", "v4:t7"]);
  });

  it("brings the 30-message conversation to the top for `long`", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4", "long"] });
    const head = (await engine.listThreads({ view: INBOX, tab: { kind: "personal" }, limit: 1 }))
      .rows[0]!;
    expect(head.threadId).toBe("v4:x1");
    expect(head.subject).toBe(V4_LONG_SUBJECT_ROW);
  });

  it("gives the left panel the two drawn saved searches", () => {
    const saved = fixtureSettingsItems(["v4"]).filter((i) => i.kind === "saved_search");
    expect(saved.map((i) => i.value.name)).toEqual(["Fjordline", "Invoices this month"]);
    expect(fixtureSettingsItems([]).some((i) => i.kind === "saved_search")).toBe(false);
  });
});

describe("without v4", () => {
  it("keeps the reference mailbox byte-identical", () => {
    // Pinned on the generator as it stood before v4 (its RNG order is load-bearing).
    expect(fingerprint(generateFixture({ messages: 3000 }))).toBe("42f3b2c6");
  });

  it("serves the reference mailbox's six accounts and threads, scenario or not", async () => {
    const fixture = generateFixture({ messages: 2000 });
    const plain = createFakeMailEngine({ fixture });
    const empty = createFakeMailEngine({ fixture, scenario: [] });
    expect((await plain.listAccounts()).map((a) => a.id)).toEqual(
      FIXTURE_ACCOUNTS.map((a) => a.id),
    );
    const page = (e: typeof plain) => e.listThreads({ view: INBOX, limit: 50 });
    expect(await page(plain)).toEqual(await page(empty));
    expect((await page(plain)).rows.some((r) => r.threadId.startsWith("v4:"))).toBe(false);
  });
});

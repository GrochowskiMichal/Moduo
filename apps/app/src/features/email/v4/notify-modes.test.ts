// MV4-12a (AC64): each account's notification mode decides what notifies and what the
// Dock badge counts; a notification's click opens its conversation.
import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";

import { ENTITY_OPEN_EVENT, entityOpenTarget } from "@/lib/entity-open";
import { mailViewKey } from "@/lib/runtime.types";
import type { MailCounts, MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { DEFAULT_MAIL_BEHAVIOR } from "../engine/behavior";
import { createMailController } from "../engine/controller";
import { openMailConversation } from "../engine/notify-desktop";
import { createMailStore } from "../store/mail-store";
import { createFakeMailEngine } from "../testing/fake-engine";
import type { FixtureMessage } from "../testing/fixture";
import { HOME, NW } from "../testing/v4-conversations";
import { V4_NOW_MS } from "../testing/v4-fixture";
import {
  followNotifyModes,
  notifiesFor,
  notifyModeFor,
  notifyPolicy,
  readNotifyModes,
  resetNotifyModesForTest,
  setNotifyMode,
} from "./notify-modes";

const box = (id: string) => ({ kind: "mailbox", mailboxId: id }) as const;
const flush = () => new Promise((r) => setTimeout(r, 0));

function row(extra: Partial<MailThreadRow>): MailThreadRow {
  return {
    threadId: "t1",
    accountId: NW,
    subject: "Hello",
    snippet: "",
    senders: [{ name: "Ana Ruiz", email: "ana@fjordline.example" }],
    lastDateMs: 0,
    messageCount: 1,
    unread: true,
    pinned: false,
    hasAttachments: false,
    hasInvite: false,
    tab: "personal",
    priority: false,
    muted: false,
    snoozedUntilMs: null,
    followUpAtMs: null,
    returnReason: null,
    ...extra,
  };
}

const counts: MailCounts = {
  byViewKey: {
    [mailViewKey(box("nw:inbox"))]: 9,
    [mailViewKey(box("nw:inbox"), { kind: "personal" })]: 4,
    [mailViewKey(box("home:inbox"))]: 5,
    [mailViewKey(box("home:inbox"), { kind: "personal" })]: 2,
  },
  badge: 6,
  priorityByAccount: { [NW]: 1, [HOME]: 3 },
};
const accounts = [{ id: NW }, { id: HOME }];
const inboxes = { [NW]: "nw:inbox", [HOME]: "home:inbox" };

beforeEach(() => {
  window.localStorage.clear();
  resetNotifyModesForTest();
});
afterEach(() => resetNotifyModesForTest());

describe("notification modes per account (AC64)", () => {
  it("each account's badge share follows its mode", () => {
    const badge = (nw: string, home: string) =>
      notifyPolicy(accounts, inboxes, { [NW]: nw, [HOME]: home } as never).badge(counts);
    expect(badge("all", "all")).toBe(14);
    expect(badge("people", "priority")).toBe(4 + 3);
    expect(badge("priority", "none")).toBe(1);
    expect(badge("none", "none")).toBe(0);
    // Nobody chose, and the engine counts Priority people: the quiet default (call 132 b).
    expect(notifyPolicy(accounts, inboxes, {}).badge(counts)).toBe(1 + 3);
    // A mode someone chose stays as chosen.
    expect(notifyPolicy(accounts, inboxes, { [NW]: "people" }).badge(counts)).toBe(4 + 3);
    // An engine without the Priority count: nobody chose reads People, so nothing goes silent.
    const { priorityByAccount: _, ...today } = counts;
    expect(notifyPolicy(accounts, inboxes, {}).badge(today)).toBe(4 + 2);
    expect(notifyPolicy(accounts, inboxes, { [NW]: "none" }).badge(today)).toBe(2);
  });

  it("an account nobody set notifies for Priority people only where the engine counts them", () => {
    const person = row({ tab: "personal" });
    const vip = row({ tab: "notifications", priority: true });
    const quiet = notifyPolicy(accounts, inboxes, {}, [], () => true);
    expect([person, vip].map((r) => quiet.notify(r))).toEqual([false, true]);
    const today = notifyPolicy(accounts, inboxes, {});
    expect([person, vip].map((r) => today.notify(r))).toEqual([true, false]);
    expect(notifyModeFor({}, NW, true)).toBe("priority");
    expect(notifyModeFor({}, NW)).toBe("people");
    expect(notifyModeFor({ [NW]: "all" }, NW, true)).toBe("all");
  });

  it("what notifies follows the mode", () => {
    const person = row({ tab: "personal" });
    const update = row({ tab: "notifications" });
    const vip = row({ tab: "notifications", priority: true });
    expect([person, update, vip].map((r) => notifiesFor(r, "all"))).toEqual([true, true, true]);
    expect([person, update, vip].map((r) => notifiesFor(r, "people"))).toEqual([
      true,
      false,
      false,
    ]);
    expect([person, update, vip].map((r) => notifiesFor(r, "priority"))).toEqual([
      false,
      false,
      true,
    ]);
    expect([person, update, vip].map((r) => notifiesFor(r, "none"))).toEqual([false, false, false]);
    expect(notifiesFor(row({ unread: false }), "all")).toBe(false);
  });

  it("keeps each person's modes apart, and nothing with no one signed in", () => {
    setNotifyMode("u1", NW, "none");
    setNotifyMode(null, NW, "all");
    expect(readNotifyModes("u1")).toEqual({ [NW]: "none" });
    expect(readNotifyModes("u2")).toEqual({});
    expect(readNotifyModes(null)).toEqual({});
  });
});

describe("the controller on the modes (AC64)", () => {
  function setup() {
    const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
    const store = createMailStore();
    const notes: { title: string; threadId?: string }[] = [];
    const dock: number[] = [];
    const controller = createMailController({
      engine,
      store,
      behavior: DEFAULT_MAIL_BEHAVIOR,
      now: () => V4_NOW_MS,
      notify: (title, _body, threadId) => notes.push({ title, threadId }),
      setDockBadge: (n) => dock.push(n),
      sweepMs: 600_000,
    });
    return { engine, store, controller, notes, dock };
  }

  function message(n: number, accountId: string): FixtureMessage {
    return {
      id: `n${n}`,
      accountId,
      mailboxRole: "inbox",
      threadId: `${accountId}:n${n}`,
      messageId: `<n${n}@fixture.moduo.test>`,
      inReplyTo: null,
      fromName: "Ines Ferreira",
      fromEmail: "ines@harbour.example",
      to: ["maciej@northwind.studio"],
      subject: `Question ${n}`,
      snippet: "snippet",
      bodyText: "body",
      dateMs: V4_NOW_MS + n,
      flags: 0,
      listUnsubscribe: null,
      precedence: null,
      autoSubmitted: null,
      attachmentNames: [],
      hasInvite: false,
    };
  }

  it("the Dock and the nav badge follow each account's mode, and a change applies at once", async () => {
    const s = setup();
    await s.controller.start();
    setNotifyMode("u1", NW, "people");
    setNotifyMode("u1", HOME, "people");
    const stop = followNotifyModes({
      userId: "u1",
      engine: s.engine,
      store: s.store,
      controller: s.controller,
    });
    await flush();
    await flush();
    const c = s.store.getState().counts!;
    const personal = (id: string) =>
      c.byViewKey[mailViewKey(box(`${id}:inbox`), { kind: "personal" })] ?? 0;
    const all = (id: string) => c.byViewKey[mailViewKey(box(`${id}:inbox`))] ?? 0;
    expect(s.store.getState().badge).toBe(personal(NW) + personal(HOME));
    setNotifyMode("u1", NW, "all");
    setNotifyMode("u1", HOME, "none");
    expect(s.store.getState().badge).toBe(all(NW));
    expect(s.dock.at(-1)).toBe(all(NW));
    stop();
    // Off: back to the behavior's badge (Personal across accounts).
    expect(s.store.getState().badge).toBe(c.badge);
    s.controller.stop();
  });

  it("new mail notifies by its account's mode and names its conversation", async () => {
    const s = setup();
    await s.controller.start();
    const stop = followNotifyModes({
      userId: "u1",
      engine: s.engine,
      store: s.store,
      controller: s.controller,
    });
    setNotifyMode("u1", NW, "people");
    setNotifyMode("u1", HOME, "none");
    s.engine.deliver(message(1, NW));
    s.engine.deliver(message(2, HOME));
    await flush();
    await flush();
    const mail = s.notes.filter((n) => n.title === "Ines Ferreira");
    expect(mail).toEqual([{ title: "Ines Ferreira", threadId: `${NW}:n1` }]);
    // Reminders you set name their conversation too.
    expect(s.notes.find((n) => n.title === "Follow-up due")?.threadId).toBe("v4:f1");
    stop();
    s.controller.stop();
  });

  it("a notification's click opens that conversation in Mail", () => {
    const opened: unknown[] = [];
    const on = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(ENTITY_OPEN_EVENT, on);
    openMailConversation("acc-northwind:n1");
    window.removeEventListener(ENTITY_OPEN_EVENT, on);
    const detail = opened[0] as { type: string; id: string };
    expect(entityOpenTarget(detail.type, detail.id)).toEqual({
      to: "/email",
      search: { thread: "acc-northwind:n1" },
      intentId: "acc-northwind:n1",
    });
  });
});

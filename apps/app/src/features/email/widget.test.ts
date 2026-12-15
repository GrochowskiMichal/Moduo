// HW-18 — "inbox rows": the Inbox widget's shaper reads Mail's own row
// (`MailThreadRow`, the desktop engine's) into W49's three parts, with true
// counts, the account lines in Mail's words and the widget's states.

import { describe, expect, it } from "@rstest/core";

import { LABEL_COLORS } from "@/components/tag-colors";
import type { MailAccount, MailCounts, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { mailViewKey } from "@/lib/runtime.types.mail-engine";

import { v4When } from "./v4/list-model";
import { backText } from "./v4/places-model";
import { type MailHomeSnapshot, shapeEmailInbox } from "./widget";

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const NOW = new Date(at(15, 10, 15));
const INBOX_KEY = mailViewKey({ kind: "unified", role: "inbox" });

function account(over: Partial<MailAccount> = {}): MailAccount {
  return {
    id: "work",
    address: "me@work.com",
    displayName: "Work",
    provider: "gmail",
    hue: 250,
    syncState: "idle",
    backfillProgress: null,
    lastError: null,
    ...over,
  };
}

function row(over: Partial<MailThreadRow> & { threadId: string }): MailThreadRow {
  return {
    accountId: "work",
    subject: "Re: Revised scope, two small notes",
    snippet: "Looks good overall.",
    senders: [{ name: "Jonas Schmidt", email: "jonas@northwind.com" }],
    lastDateMs: at(15, 9, 0),
    messageCount: 1,
    unread: true,
    pinned: false,
    hasAttachments: false,
    hasInvite: false,
    tab: "personal",
    priority: false,
    muted: false,
    snoozedUntilMs: null,
    ...over,
  };
}

function snapshot(over: Partial<MailHomeSnapshot> = {}): MailHomeSnapshot {
  return {
    web: false,
    accounts: [account()],
    counts: null,
    inbox: [],
    snoozed: [],
    followups: [],
    ...over,
  };
}

const counts = (inboxUnread: number): MailCounts => ({
  byViewKey: { [INBOX_KEY]: inboxUnread },
  badge: inboxUnread,
});

describe("inbox rows", () => {
  it("Unread lists the unread Inbox conversations, newest first, as Mail's row", () => {
    const view = shapeEmailInbox(
      snapshot({
        counts: counts(2),
        inbox: [
          row({ threadId: "old", lastDateMs: at(14, 18) }),
          row({ threadId: "read", unread: false, lastDateMs: at(15, 10) }),
          row({
            threadId: "new",
            lastDateMs: at(15, 9, 58),
            senders: [
              { name: "Me", email: "me@work.com" },
              { name: "Ana Nowak", email: "ana@studio.pl" },
            ],
            subject: "Q1 hiring plan comments",
            snippet: "I left comments on the second tab.",
            messageCount: 3,
            hasAttachments: true,
            hasInvite: true,
          }),
        ],
      }),
      { now: NOW },
    );
    expect(view.state).toBe("ready");
    expect(view.unread.name).toBe("Unread");
    expect(view.unread.rows.map((r) => r.refId)).toEqual(["new", "old"]);
    const first = view.unread.rows[0]!;
    // The newest person who isn't you, as Mail names a row.
    expect(first.fromName).toBe("Ana Nowak");
    expect(first.person).toEqual({ name: "Ana Nowak", email: "ana@studio.pl" });
    expect(first.subject).toBe("Q1 hiring plan comments");
    expect(first.snippet).toBe("I left comments on the second tab.");
    expect(first.messageCount).toBe(3);
    expect(first.unread).toBe(true);
    expect(first.hasAttachments).toBe(true);
    expect(first.hasInvite).toBe(true);
    expect(first.accountId).toBe("work");
    expect(first.automated).toBe(false);
    expect(first.slot).toBe(
      v4When(row({ threadId: "x", lastDateMs: at(15, 9, 58) }), NOW.getTime()),
    );
    expect(first.flags.map((f) => f.id)).toEqual(["attachment", "invite"]);
    // One account: no ring.
    expect(first.ring).toBeNull();
  });

  it("counts are true counts, never the cut list", () => {
    const inbox = Array.from({ length: 4 }, (_, i) =>
      row({ threadId: `t${i}`, lastDateMs: at(15, 9, i) }),
    );
    const view = shapeEmailInbox(snapshot({ counts: counts(37), inbox }), { now: NOW });
    expect(view.unread.rows).toHaveLength(4);
    expect(view.unread.total).toBe(37);
    // Without the engine's count, the rows it has.
    const bare = shapeEmailInbox(snapshot({ inbox }), { now: NOW });
    expect(bare.unread.total).toBe(4);
  });

  it("an automated sender (notifications, newsletters) reads as automated", () => {
    const view = shapeEmailInbox(
      snapshot({
        inbox: [
          row({
            threadId: "stripe",
            tab: "notifications",
            senders: [{ name: "Stripe", email: "receipts@stripe.com" }],
          }),
        ],
      }),
      { now: NOW },
    );
    expect(view.unread.rows[0]!.automated).toBe(true);
  });

  it("Back today is what comes back from a snooze by the end of today, soonest first", () => {
    const view = shapeEmailInbox(
      snapshot({
        snoozed: [
          row({ threadId: "tomorrow", snoozedUntilMs: at(16, 9) }),
          row({ threadId: "two", snoozedUntilMs: at(15, 14) }),
          row({ threadId: "nine", snoozedUntilMs: at(15, 9) }),
          row({ threadId: "none", snoozedUntilMs: null }),
        ],
      }),
      { now: NOW },
    );
    expect(view.back.name).toBe("Back today");
    expect(view.back.rows.map((r) => r.refId)).toEqual(["nine", "two"]);
    expect(view.back.total).toBe(2);
    expect(view.back.rows[1]!.slot).toBe(backText(at(15, 14), NOW.getTime()));
  });

  it("Waiting for a reply names whom you wrote to, its age, and a due reminder as a flag", () => {
    const view = shapeEmailInbox(
      snapshot({
        followups: [
          row({
            threadId: "later",
            unread: false,
            followUpAtMs: at(18, 9),
            lastDateMs: at(10, 11),
            to: [{ name: "Marta Kowalczyk", email: "marta@studio.pl" }],
            snippet: "Could you send the final files?",
          }),
          row({
            threadId: "due",
            unread: false,
            followUpAtMs: at(15, 9),
            lastDateMs: at(12, 16),
            to: [{ name: "Jonas Schmidt", email: "jonas@northwind.com" }],
            snippet: "Could you sign and send it back?",
          }),
        ],
      }),
      { now: NOW },
    );
    expect(view.wait.name).toBe("Waiting for a reply");
    expect(view.wait.rows.map((r) => r.refId)).toEqual(["due", "later"]);
    const due = view.wait.rows[0]!;
    expect(due.fromName).toBe("To Jonas Schmidt");
    expect(due.snippet).toBe("You: Could you sign and send it back?");
    expect(due.slot).toBe("3 days");
    expect(due.followUpAtMs).toBe(at(15, 9));
    expect(due.followUpDue).toBe(true);
    expect(due.flags[0]).toEqual({
      id: "followup",
      // The studio's words; Mail's own line is "No reply, due today".
      text: "Due today",
      warn: true,
    });
    const later = view.wait.rows[1]!;
    expect(later.followUpDue).toBe(false);
    expect(later.flags.some((f) => f.id === "followup")).toBe(false);
    expect(later.slot).toBe("5 days");
  });

  it("an age reads Today, 1 day, then days", () => {
    const view = shapeEmailInbox(
      snapshot({
        followups: [
          row({ threadId: "a", followUpAtMs: at(20, 9), lastDateMs: at(15, 8) }),
          row({ threadId: "b", followUpAtMs: at(21, 9), lastDateMs: at(14, 8) }),
        ],
      }),
      { now: NOW },
    );
    expect(view.wait.rows.map((r) => r.slot)).toEqual(["Today", "1 day"]);
  });

  it("with two accounts each row carries its account's ring, in Mail's order", () => {
    const view = shapeEmailInbox(
      snapshot({
        accounts: [account(), account({ id: "home", address: "me@home.com", displayName: "" })],
        inbox: [
          row({ threadId: "w", accountId: "work" }),
          row({ threadId: "h", accountId: "home" }),
        ],
      }),
      { now: NOW },
    );
    const ring = Object.fromEntries(view.unread.rows.map((r) => [r.refId, r.ring]));
    expect(ring).toEqual({ w: LABEL_COLORS[0], h: LABEL_COLORS[1] });
    expect(view.accounts).toEqual([
      { id: "work", label: "Work", ring: LABEL_COLORS[0] },
      { id: "home", label: "me@home.com", ring: LABEL_COLORS[1] },
    ]);
  });

  it("an account filter keeps that account's rows, counted from them", () => {
    const view = shapeEmailInbox(
      snapshot({
        accounts: [account(), account({ id: "home", address: "me@home.com" })],
        counts: counts(30),
        inbox: [
          row({ threadId: "w", accountId: "work" }),
          row({ threadId: "h", accountId: "home" }),
        ],
        snoozed: [row({ threadId: "s", accountId: "home", snoozedUntilMs: at(15, 14) })],
        followups: [row({ threadId: "f", accountId: "work", followUpAtMs: at(16, 9) })],
      }),
      { now: NOW, account: "home" },
    );
    expect(view.unread.rows.map((r) => r.refId)).toEqual(["h"]);
    expect(view.unread.total).toBe(1);
    expect(view.back.rows.map((r) => r.refId)).toEqual(["s"]);
    expect(view.wait.total).toBe(0);
  });

  it("a saved account that's gone reads as all accounts", () => {
    const view = shapeEmailInbox(
      snapshot({
        counts: counts(30),
        inbox: [row({ threadId: "w", accountId: "work" })],
      }),
      { now: NOW, account: "removed" },
    );
    expect(view.unread.rows.map((r) => r.refId)).toEqual(["w"]);
    expect(view.unread.total).toBe(30);
  });

  it("a part switched off in settings is empty", () => {
    const view = shapeEmailInbox(
      snapshot({
        snoozed: [row({ threadId: "s", snoozedUntilMs: at(15, 14) })],
        followups: [row({ threadId: "f", followUpAtMs: at(16, 9) })],
      }),
      { now: NOW, show: { back: false, wait: true } },
    );
    expect(view.back.rows).toEqual([]);
    expect(view.back.total).toBe(0);
    expect(view.wait.total).toBe(1);
  });
});

describe("the Inbox widget's states", () => {
  it("is the web state where the engine isn't (Moduo on the web)", () => {
    expect(shapeEmailInbox(snapshot({ web: true, accounts: [] }), { now: NOW }).state).toBe("web");
  });

  it("asks to connect with no account", () => {
    expect(shapeEmailInbox(snapshot({ accounts: [] }), { now: NOW }).state).toBe("connect");
  });

  it("is the first sync while an account brings in its newest mail and none is here yet", () => {
    const first = snapshot({ accounts: [account({ syncState: "first_sync" })] });
    expect(shapeEmailInbox(first, { now: NOW }).state).toBe("first");
    const arriving = { ...first, inbox: [row({ threadId: "a" })] };
    expect(shapeEmailInbox(arriving, { now: NOW }).state).toBe("ready");
  });

  it("says in Mail's words when an account needs signing in again or couldn't sync", () => {
    const view = shapeEmailInbox(
      snapshot({
        accounts: [
          account({ id: "work", displayName: "Work", syncState: "error" }),
          account({ id: "home", displayName: "Personal", syncState: "reconnect" }),
        ],
      }),
      { now: NOW },
    );
    expect(view.lines).toEqual([
      {
        kind: "reconnect",
        accountId: "home",
        title: "Personal needs you to sign in again",
        body: "Its new mail is paused until you sign in; other accounts keep syncing.",
      },
      { kind: "error", accountId: "work", title: "Work couldn't sync", body: null },
    ]);
  });

  it("says Offline once when every account is offline", () => {
    const view = shapeEmailInbox(
      snapshot({
        accounts: [
          account({ syncState: "offline" }),
          account({ id: "home", syncState: "offline" }),
        ],
      }),
      { now: NOW },
    );
    expect(view.lines).toEqual([
      { kind: "offline", accountId: null, title: "Offline, changes will sync", body: null },
    ]);
  });
});

// The `v4` lab world (specs/mail-v4.md, MV4-2a): the final prototype's small studio
// on a Tuesday, so Mail v4's screens look like their frames on the fixture engine.
// Source: `.design/email-v4/prototypes/final.html` (its `people`, `T`, `ASIDE`, the
// places and readers). `moduo:mail:fixture-scenario` naming `v4` swaps the random
// reference mailbox for this one (fake-engine.ts).
//
// Dates are written as (day offset, clock time) from the prototype's Tuesday and land
// on the engine clock's own local day, so "10:42" reads 10:42 on any day. With the
// clock pinned to `V4_NOW_MS` the weekdays read as drawn too ("Mon", "Thu 27 Nov").
//
// One conversation lives in one place. The prototype reuses its twelve inbox rows in
// Set aside, Snoozed and the 30-message reader; here those places get their own
// conversations (copies where the frame copies), so the inbox is exactly the twelve
// `#default` rows and every count agrees with the frames.
//
// What the engine can't hold (a task, an assignee, an agent's draft, an invite's
// clash, a newsletter's open rate, a scheduled time) is in `v4Extras()`, keyed by
// thread id, for the blocks that draw it to read until the real modules feed it.

import { MAIL_FLAG_BITS } from "@contracts/mail";

import type { Fixture, FixtureMessage } from "./fixture";
import { agentConversations } from "./v4-agents-world";
import {
  type Conv,
  CONVERSATIONS,
  HOME as HOME_ACCOUNT,
  type Msg,
  NW,
  V4_ACCOUNTS,
  V4_ASIDE_LONG_EXTRA,
  V4_CLEAR_EXTRA,
  V4_GROUPED_EXTRA,
  V4_PEOPLE,
  type V4Person,
  type V4PersonKey,
  type When,
} from "./v4-conversations";
import { searchFilesConversations, searchLongConversations } from "./v4-search-world";
import { zeroOfferConversations } from "./v4-zero-world";

export {
  V4_ACCOUNTS,
  V4_LONG_SUBJECT,
  V4_LONG_SUBJECT_ROW,
  V4_PEOPLE,
  type V4Person,
  type V4PersonKey,
} from "./v4-conversations";

/** The prototype's clock: Tuesday 25 Nov 2025, 15:00 on this computer (the frames' day). */
export const V4_NOW_MS = new Date(2025, 10, 25, 15, 0).getTime();

/** The thread ids the inbox holds in `#default`, newest first (the `#simple` order). */
export const V4_INBOX_IDS = [
  "v4:t1",
  "v4:n1",
  "v4:t2",
  "v4:t3",
  "v4:n2",
  "v4:t4",
  "v4:t7",
  "v4:n3",
  "v4:r1",
  "v4:t5",
  "v4:t6",
  "v4:n4",
] as const;

/** Set aside's conversations (`#set-aside`), set aside on Monday at 17:30. */
export const V4_SET_ASIDE_IDS = ["v4:a1", "v4:a2", "v4:a3"] as const;

/** Saved searches as the left panel draws them; Fjordline is shown as a tab (6 a). */
export const V4_SAVED_SEARCHES = [
  { id: "ss-fjordline", name: "Fjordline", query: "from:fjordline.example", tab: true },
  { id: "ss-invoices", name: "Invoices this month", query: "invoice after:2025-11-01", tab: false },
] as const;

/** `#long`'s further saved searches (the `long` scenario beside `v4`): four more tabs
 *  (Invoices this month becomes one too), then searches past the panel's six. */
export const V4_LONG_SAVED_SEARCHES = [
  { id: "ss-kestrel", name: "Kestrel Labs", query: "from:kestrel.example", tab: true },
  { id: "ss-harbour", name: "Harbour Bank", query: "from:harbourbank.example", tab: true },
  { id: "ss-lumen", name: "Lumen", query: "from:lumen.example", tab: true },
  {
    id: "ss-pdf",
    name: "Has a PDF, this year",
    query: "has:attachment after:2025-01-01",
    tab: false,
  },
  ...["Contracts", "Receipts", "Team", "Travel", "Press"].map((name) => ({
    id: `ss-${name.toLowerCase()}`,
    name,
    query: name.toLowerCase(),
    tab: false,
  })),
] as const;

type DayBase = { y: number; m: number; d: number };

function dayBase(nowMs: number): DayBase {
  const d = new Date(nowMs);
  return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
}

/** A drawn (day, clock) on the clock's own local day. */
function clockMs(base: DayBase, [day, hm]: When): number {
  const [h, min] = hm.split(":").map(Number);
  return new Date(base.y, base.m, base.d + day, h ?? 0, min ?? 0).getTime();
}

/** A drawn day as Tasks writes due dates: YYYY-MM-DD, local. */
function dayKey(base: DayBase, day: number): string {
  const d = new Date(base.y, base.m, base.d + day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** What the engine keeps beside a conversation's messages. */
export type V4ThreadState = {
  threadId: string;
  snoozedUntilMs?: number;
  followUpAtMs?: number;
  newSender?: boolean;
  /** Set aside (MV4-6): when ("set aside Mon"). */
  setAsideAtMs?: number;
};

export type V4World = { fixture: Fixture; threads: V4ThreadState[] };

const person = (key: V4PersonKey) => V4_PEOPLE[key] as V4Person;

type Who = { name: string; email: string };

/** The headers the classifier reads: a newsletter's List-Unsubscribe, a bot's Auto-Submitted. */
function classifyHeaders(c: Conv, from: Who) {
  return {
    listUnsubscribe: c.newsletter ? `<https://${from.email.split("@")[1]}/unsubscribe>` : null,
    precedence: c.newsletter ? "bulk" : null,
    autoSubmitted: c.automated ? "auto-generated" : null,
  };
}

/** The optional parts only some drawn messages have. */
function optionalParts(msg: Msg, cc: Who[]): Partial<FixtureMessage> {
  const out: Partial<FixtureMessage> = {};
  if (cc.length > 0) out.cc = cc.map((p) => p.email);
  if (msg.attachments) out.attachmentSizes = msg.attachments.map((a) => a.size);
  if (msg.html) out.bodyHtml = msg.html;
  if (msg.trackers) out.trackerCount = msg.trackers;
  return out;
}

/** The list's line: the first line of substance, past a greeting. */
function snippetOf(msg: Msg): string {
  const line = msg.body.split("\n").find((l) => l.trim() && !/^(hi|hey)\b/i.test(l));
  return msg.snippet ?? line ?? msg.body;
}

function toMessage(
  c: Conv,
  k: number,
  ctx: { base: DayBase; own: Who; prevId: string | null },
): FixtureMessage {
  const msg = c.messages[k]!;
  const who = (key: V4PersonKey): Who => (key === "me" ? ctx.own : person(key));
  const from = who(msg.from);
  const to = (msg.to ?? []).map(who);
  const recipients = to.length > 0 ? to : [ctx.own];
  const cc = (msg.cc ?? []).map(who);
  const names = Object.fromEntries([...recipients, ...cc].map((p) => [p.email, p.name]));
  const seen = msg.unread ? 0 : MAIL_FLAG_BITS.seen;
  const reply = k > 0 && !c.subject.startsWith("Re: ");
  return {
    id: `${c.id}:m${k + 1}`,
    accountId: c.account,
    mailboxRole: c.role,
    threadId: c.id,
    messageId: `<${c.id.replace(":", "-")}.${k + 1}@v4.moduo.test>`,
    inReplyTo: ctx.prevId,
    fromName: from.name,
    fromEmail: from.email,
    to: recipients.map((p) => p.email),
    subject: reply ? `Re: ${c.subject}` : c.subject,
    snippet: snippetOf(msg),
    bodyText: msg.body,
    dateMs: clockMs(ctx.base, msg.at),
    flags: c.draft ? seen | MAIL_FLAG_BITS.draft : seen,
    ...classifyHeaders(c, from),
    attachmentNames: (msg.attachments ?? []).map((a) => a.name),
    hasInvite: !!c.invite && k === c.messages.length - 1,
    names,
    ...optionalParts(msg, cc),
  };
}

/**
 * A conversation's messages in the order the engine meets them. A row's senders are
 * "newest last" (the port) by first appearance, so the newest message's sender goes
 * last: Ana heads her conversation as drawn though Tomasz wrote in between. Dates and
 * threading don't change.
 */
function conversationMessages(c: Conv, base: DayBase): FixtureMessage[] {
  const account = V4_ACCOUNTS.find((a) => a.id === c.account)!;
  const own = { name: V4_PEOPLE.me.name, email: account.address };
  const out: FixtureMessage[] = [];
  for (let k = 0; k < c.messages.length; k++) {
    out.push(toMessage(c, k, { base, own, prevId: out.at(-1)?.messageId ?? null }));
  }
  const newest = out.at(-1)?.fromEmail;
  return [
    ...out.filter((m) => m.fromEmail !== newest),
    ...out.filter((m) => m.fromEmail === newest),
  ];
}

/** When the frame's three were set aside ("set aside Mon"). */
const V4_SET_ASIDE_AT: When = [-1, "17:30"];

function threadState(c: Conv, base: DayBase): V4ThreadState | null {
  const state: V4ThreadState = { threadId: c.id };
  if (c.snoozedUntil) state.snoozedUntilMs = clockMs(base, c.snoozedUntil);
  if (c.followUpAt) state.followUpAtMs = clockMs(base, c.followUpAt);
  if (c.newSender) state.newSender = true;
  if (c.setAside) state.setAsideAtMs = clockMs(base, V4_SET_ASIDE_AT);
  return Object.keys(state).length > 1 ? state : null;
}

/** The synthetic Personal mail `#long` adds under its head conversation: 300 read
 *  conversations from 60 people over the last ten weeks (MV4-2). */
function longConversations(): Conv[] {
  const first = [
    "Alex",
    "Bea",
    "Chris",
    "Dina",
    "Emil",
    "Fay",
    "Gus",
    "Hana",
    "Ivo",
    "Jun",
    "Kai",
    "Lea",
  ];
  const last = ["Moreau", "Novak", "Okafor", "Petrov", "Quinn"];
  const topics = [
    "the Q1 plan",
    "next week's review",
    "the invoice",
    "the brief",
    "the shoot",
    "the launch",
  ];
  return Array.from({ length: 300 }, (_, i) => {
    const name = `${first[i % first.length]} ${last[Math.floor(i / first.length) % last.length]}`;
    const email = `${name.toLowerCase().replace(" ", ".")}@clients.example`;
    return {
      id: `v4:long${i}`,
      account: i % 7 === 0 ? HOME_ACCOUNT : NW,
      role: "inbox",
      subject: `About ${topics[i % topics.length]} (${i + 1})`,
      from: { name, email },
      messages: [
        {
          from: "me" as V4PersonKey,
          at: [
            -1 - Math.floor(i / 5),
            `${9 + (i % 8)}:${String((i * 7) % 60).padStart(2, "0")}`,
          ] as const,
          body: `A note on ${topics[i % topics.length]}, with the numbers you asked for.`,
        },
      ],
    } as Conv & { from: Who };
  });
}

/** `subscriptions` (#subscriptions): Field Notes weekly (2 of 10 opened, its newest in the
 *  Inbox already, the rest done), Figma and Linear daily (0 and 12 of 30) and Stripe's receipts (4 of 9). */
function subscriptionConversations(): Conv[] {
  const senders: [key: V4PersonKey, n: number, every: number, read: number, what: string][] = [
    ["fn", 9, 7, 2, "Field Notes"],
    ["figma", 30, 1, 0, "What's new in Figma"],
    ["linear", 30, 1, 12, "Your Linear digest"],
    ["stripe", 9, 3, 4, "Your receipt"],
  ];
  return senders.flatMap(([from, n, every, read, what]) =>
    Array.from({ length: n }, (_, i): Conv => ({
      id: `v4:sub-${from}-${i}`,
      account: from === "fn" ? HOME_ACCOUNT : NW,
      // In Archive, so the Inbox and its counts stay as `#default` draws them.
      role: "archive",
      newsletter: true,
      subject: `${what} #${n - i}`,
      messages: [
        {
          from,
          at: [-1 - i * every - (from === "stripe" ? i % 2 : 0), "7:00"],
          body: `${what}: this issue's notes.`,
          unread: i >= read,
        },
      ],
    })),
  );
}

/**
 * The messages a lab state adds to the v4 world (`grouped`, `clear`, `long`); the fake
 * engine delivers them once the world is loaded.
 */
export function v4ScenarioMessages(nowMs: number, scenario: ReadonlySet<string>): FixtureMessage[] {
  const base = dayBase(nowMs);
  const out: FixtureMessage[] = [];
  if (scenario.has("grouped"))
    out.push(...V4_GROUPED_EXTRA.flatMap((c) => conversationMessages(c, base)));
  if (scenario.has("clear"))
    out.push(...V4_CLEAR_EXTRA.flatMap((c) => conversationMessages(c, base)));
  if (scenario.has("asideLong"))
    out.push(...V4_ASIDE_LONG_EXTRA.flatMap((c) => conversationMessages(c, base)));
  // MV4-8: search's 2,000 invoices and the Files filter's 86 files.
  if (scenario.has("searchLong"))
    out.push(...searchLongConversations(base).flatMap((c) => conversationMessages(c, base)));
  if (scenario.has("searchFiles"))
    out.push(...searchFilesConversations(base).flatMap((c) => conversationMessages(c, base)));
  // Call 162: a first sync that brought 620 older conversations into Northwind's Inbox.
  if (scenario.has("zeroOffer"))
    out.push(...zeroOfferConversations().flatMap((c) => conversationMessages(c, base)));
  // MV4-11: the notifications Claude files (`#agents`).
  if (["agents", "agentsMoved", "agentsOff"].some((n) => scenario.has(n)))
    out.push(...agentConversations().flatMap((c) => conversationMessages(c, base)));
  // MV4-9: Subscriptions' senders (`#subscriptions`).
  if (scenario.has("subscriptions"))
    out.push(
      ...subscriptionConversations()
        .flatMap((c) => conversationMessages(c, base))
        // Figma's newsletter comes from its own address, not the no-reply notifications'.
        .map((m) =>
          m.fromEmail === "no-reply@figma.example" ? { ...m, fromEmail: "news@figma.example" } : m,
        ),
    );
  if (scenario.has("long")) {
    for (const c of longConversations() as (Conv & { from: Who })[]) {
      const [m] = conversationMessages(c, base);
      if (m) out.push({ ...m, fromName: c.from.name, fromEmail: c.from.email });
    }
  }
  return out;
}

/** `asideLong`'s further set-aside conversations (2a:aside-long), with when. */
export function v4AsideLongStates(nowMs: number): V4ThreadState[] {
  const base = dayBase(nowMs);
  return V4_ASIDE_LONG_EXTRA.map((c) => ({
    threadId: c.id,
    setAsideAtMs: clockMs(base, V4_SET_ASIDE_AT),
  }));
}

/** `#long`'s head conversation is from 40 people: the two newest and "+38". */
export function v4LongSenders(): { name: string; email: string }[] {
  const crowd = Array.from({ length: 38 }, (_, i) => ({
    name: `Kestrel guest ${i + 1}`,
    email: `guest${i + 1}@kestrel.example`,
  }));
  return [
    ...crowd,
    { name: V4_PEOPLE.alexandra.name, email: V4_PEOPLE.alexandra.email },
    { name: V4_PEOPLE.dana.name, email: V4_PEOPLE.dana.email },
  ];
}

/** The prototype's mailbox on the local day of `nowMs`. */
export function buildV4World(nowMs: number): V4World {
  const base = dayBase(nowMs);
  const messages = CONVERSATIONS.flatMap((c) => conversationMessages(c, base));
  const threads = CONVERSATIONS.map((c) => threadState(c, base)).filter(
    (s): s is V4ThreadState => s !== null,
  );
  return { fixture: { accounts: V4_ACCOUNTS, messages }, threads };
}

/** The scheduled sends `#outbox` draws (the `outbox` scenario beside `v4`). */
export function v4Outbox(nowMs: number) {
  const base = dayBase(nowMs);
  return [
    {
      threadId: "outbox:v4:o1",
      accountId: NW,
      subject: "Re: Spring campaign: hero photos and the launch date",
      to: [V4_PEOPLE.ana.email],
      toNames: [V4_PEOPLE.ana.name],
      snippet: "Hi Ana, two crops attached: square for social, wide for the terminal screens.",
      sendAtMs: clockMs(base, [6, "9:00"]),
    },
    {
      threadId: "outbox:v4:o2",
      accountId: NW,
      subject: "Re: Invoice 2026-114 for the Fjordline shoot",
      to: [V4_PEOPLE.marco.email],
      toNames: [V4_PEOPLE.marco.name],
      snippet: "Paid today, thanks for the quick turnaround on the shoot.",
      sendAtMs: clockMs(base, [1, "9:00"]),
    },
  ];
}

/**
 * The work and cross-module bits a frame shows on or beside a conversation, which the
 * mail engine doesn't hold. Stand-ins until Tasks, Calendar and the agents' queue
 * feed them: a block that draws one reads it here by thread id.
 */
export type V4Extras = {
  /** The task made from this email (Tasks stand-in). `due` is YYYY-MM-DD. */
  task?: {
    title: string;
    due: string | null;
    status: "todo" | "done";
    assignee: V4PersonKey;
    project: string | null;
    /** A reply came after the task was made: "New reply" (the task panel's card). */
    newReplyAtMs?: number;
    /** Who finished it, and when (58 a, `#finished`). */
    doneBy?: V4PersonKey;
    doneAtMs?: number;
  };
  /** The row's "Assigned to Tomasz". */
  assignedTo?: V4PersonKey;
  /** The row's "New reply" (a reply after the task was made, not yet seen). */
  newReply?: boolean;
  /** The row's attachment flag as drawn ("PDF"); the engine row only knows it has one. */
  attachment?: string;
  /** A grouped sender's one-line summary on its row (MV4-2, `#grouped`). */
  groupSummary?: string;
  /** Written by an agent: the row's "Agent draft". */
  agentDraft?: boolean;
  /** Details (45 a): what the email is linked to. */
  links?: {
    project?: { name: string; emails: number };
    people?: V4PersonKey[];
    event?: { title: string; startMs: number };
    note?: { title: string };
    chat?: { channel: string; excerpt: string; atMs: number };
  };
  /** "Your note on this email". */
  privateNote?: string;
  /** The invite bar (31 a): Calendar's read of the invite, and its clash. */
  invite?: {
    title: string;
    startMs: number;
    endMs: number;
    place: string;
    organizer: V4PersonKey;
    /** "with Priya Raman and 3 others". */
    others: number;
    clash: string | null;
  };
  /** "Field Notes, weekly. You opened 2 of the last 10." */
  newsletter?: { cadence: string; opened: number; of: number };
  /** Set aside: when, and the reply saved on its card. */
  setAsideAtMs?: number;
  asideDraft?: string;
  /** Sent late (`#sent-late`): when it was due and why it went later. */
  sentLate?: { dueMs: number; sentMs: number; why: string };
  /** An Outbox row's time ("Sends Mon 1 Dec, 9:00"). */
  sendAtMs?: number;
};

/** `V4Extras` by thread id, on the local day of `nowMs`. */
export function v4Extras(nowMs: number): Record<string, V4Extras> {
  const base = dayBase(nowMs);
  const at = (when: When) => clockMs(base, when);
  const setAsideAtMs = at(V4_SET_ASIDE_AT);
  const out: Record<string, V4Extras> = {
    "v4:t1": {
      task: {
        title: "Send two harbour crops to Ana",
        due: dayKey(base, 3),
        status: "todo",
        assignee: "me",
        project: "Fjordline, Spring",
        newReplyAtMs: at([0, "10:42"]),
      },
      links: {
        project: { name: "Fjordline: Spring campaign", emails: 12 },
        people: ["ana", "tom"],
        event: { title: "Fjordline weekly", startMs: at([2, "10:00"]) },
        note: { title: "Spring campaign brief" },
        chat: { channel: "#fjordline", excerpt: "warmer crop for print?", atMs: at([-1, "12:10"]) },
      },
      privateNote: "Ana prefers a call before 11:00.",
    },
    "v4:t3": {
      invite: {
        title: "Lumen kickoff",
        startMs: at([2, "14:00"]),
        endMs: at([2, "15:00"]),
        place: "Google Meet",
        organizer: "priya",
        others: 3,
        clash: "Harbour Bank review",
      },
    },
    "v4:t4": {
      assignedTo: "tom",
      task: {
        title: "Answer Dana's two questions",
        due: dayKey(base, 0),
        status: "done",
        assignee: "tom",
        project: "Kestrel Labs: Q1 retainer",
        doneBy: "tom",
        doneAtMs: at([0, "14:20"]),
      },
    },
    // `#reader-long`: "Assigned to Tomasz, and 1 more" under the subject.
    "v4:x1": {
      assignedTo: "tom",
      links: { project: { name: "Kestrel Labs: Q1 retainer", emails: 30 } },
    },
    "v4:t5": { attachment: "PDF" },
    "v4:s1": { attachment: "PDF" },
    // `#search`'s four results from Ana (MV4-8).
    "v4:q1": { attachment: "PDF" },
    "v4:q2": { attachment: "PDF" },
    "v4:q3": { attachment: "PDF" },
    "v4:q4": { attachment: "PDF" },
    "v4:n1": { groupSummary: "4 updates: 2 deploy previews, 1 review, 1 failed check" },
    "v4:r1": { newsletter: { cadence: "weekly", opened: 2, of: 10 } },
    "v4:a1": {
      setAsideAtMs,
      asideDraft: "Hi Sam, happy to. Pick any hour here: moduo.app/b/northwind/rebrand",
    },
    "v4:a2": { setAsideAtMs },
    "v4:a3": { setAsideAtMs },
    "v4:d1": { agentDraft: true },
    "v4:se1": {
      sentLate: {
        dueMs: at([0, "9:00"]),
        sentMs: at([0, "9:40"]),
        why: "your computer was asleep",
      },
    },
  };
  for (const o of v4Outbox(nowMs)) out[o.threadId] = { sendAtMs: o.sendAtMs };
  return out;
}

export type V4Event = { title: string; startMs: number; endMs: number; kind?: "focus" | "invite" };

/** Calendar stand-in: the Tuesday `#today` draws, and the invite's Thursday (`#invite`). */
export function v4Calendar(nowMs: number): { today: V4Event[]; inviteDay: V4Event[] } {
  const base = dayBase(nowMs);
  const ev = (title: string, day: number, from: string, to: string, kind?: V4Event["kind"]) => ({
    title,
    startMs: clockMs(base, [day, from]),
    endMs: clockMs(base, [day, to]),
    ...(kind ? { kind } : {}),
  });
  return {
    today: [
      ev("Studio stand-up", 0, "9:00", "9:30"),
      ev("Harbour Bank call", 0, "10:00", "11:00"),
      ev("Focus: harbour crops", 0, "11:15", "12:45", "focus"),
      ev("Lumen kickoff prep", 0, "14:00", "15:00"),
    ],
    inviteDay: [
      ev("Studio stand-up", 2, "9:00", "10:00"),
      ev("Fjordline weekly", 2, "10:00", "11:00"),
      ev("Harbour Bank review", 2, "13:30", "14:30"),
      ev("Lumen kickoff", 2, "14:00", "15:00", "invite"),
      ev("Focus: Lumen audit", 2, "15:30", "17:00", "focus"),
    ],
  };
}

/**
 * Contacts stand-in for Mail v4's right panel (MV4-5, `#contact`, `#unknown`,
 * 2a:panel-bot, 2a:panel-long): who is a contact, their open work, the next meeting and
 * their company, as the frames draw them. Jonas isn't a contact; the automated senders
 * never are. `long` (2a:panel-long) gives Dana forty open tasks.
 */
export type V4ContactFacts = {
  contact: boolean;
  openWork: { title: string; due: string }[];
  openCount?: number;
  nextMeeting?: { title: string; when: string };
  /** An unknown sender's company size ("Fjordline Ferries, 4 people"). */
  companyPeople?: number;
};

const DANA_LONG = [
  ["Answer Dana's two questions", "Today"],
  ["Q1 retainer SOW", "5 Dec"],
  ["Kestrel moodboard", "8 Dec"],
  ["Usage rights summary", "9 Dec"],
  ["Phase 2 timeline", "12 Dec"],
] as const;

export function v4ContactWorld(long: boolean): Partial<Record<V4PersonKey, V4ContactFacts>> {
  const w = (list: readonly (readonly [string, string])[]) =>
    list.map(([title, due]) => ({ title, due }));
  const danaLong = [
    ...w(DANA_LONG),
    ...Array.from({ length: 35 }, (_, i) => ({ title: `Kestrel follow-up ${i + 1}`, due: "Jan" })),
  ];
  return {
    ana: {
      contact: true,
      openWork: w([
        ["Send two harbour crops to Ana", "Fri"],
        ["Print sizes for terminal screens", "Mon"],
        ["Invoice Fjordline phase 1", "1 Dec"],
      ]),
      nextMeeting: { title: "Fjordline weekly", when: "Thu 10:00" },
    },
    sam: {
      contact: true,
      openWork: w([
        ["Rebrand concepts v1", "2 Dec"],
        ["Send Harbour Bank quote", "Fri"],
      ]),
    },
    dana: long
      ? { contact: true, openWork: danaLong, openCount: 40 }
      : {
          contact: true,
          openWork: w([
            ["Answer Dana's two questions", "Today, Tomasz"],
            ["Q1 retainer SOW", "5 Dec"],
          ]),
        },
    priya: { contact: true, openWork: w([["Lumen brand audit", "1 Dec"]]) },
    lena: { contact: true, openWork: w([["Review the hiring plan", "Fri"]]) },
    tom: { contact: true, openWork: [] },
    marco: { contact: true, openWork: w([["Pay invoice 2026-114", "5 Dec"]]) },
    ines: { contact: true, openWork: [] },
    alexandra: { contact: true, openWork: [] },
    oskar: { contact: true, openWork: [] },
    mia: { contact: true, openWork: [] },
    ruth: { contact: true, openWork: [] },
    jonas: { contact: false, openWork: [], companyPeople: 4 },
  };
}

/** Who wrote each conversation first (not you), by thread id: the right panel's
 *  "Link to {project}" stand-in reads a linked email's domain from it (call 169). */
export function v4ThreadSenders(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of CONVERSATIONS) {
    const from = c.messages.find((m) => m.from !== "me")?.from;
    if (from) out[c.id] = V4_PEOPLE[from].email;
  }
  return out;
}

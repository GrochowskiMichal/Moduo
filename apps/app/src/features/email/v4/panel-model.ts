// Mail v4's right panel, the facts it shows (specs/mail-v4.md §8, MV4-5): the person an
// email is from (Contact), the email's task and everything it links to (Task, Details),
// and the day (Today). Pure, so the views stay thin and the fixture's stand-ins and the
// real modules' reads land in the same shapes.

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { MailThreadLink } from "../commands/spine";
import type { MailContactDetail } from "../panels/contact-view";
import type { MailTaskDetail } from "../panels/task-view";
import type { MailWho } from "../reader/who-card";

/** The sender as Contact shows them (Contacts' facts, or the fixture's stand-in). */
export type V4PanelPerson = {
  name: string;
  email: string;
  role: string | null;
  company: string | null;
  /** "Client" or "Your team" beside the company. */
  companyKind: "client" | "team" | null;
  /** In Contacts; false reads "Not in your contacts" with Add as contact. */
  contact: boolean;
  /** A no-reply or bulk sender: never offered as a contact. */
  automated: boolean;
  /** What Open in Contacts opens, when known. */
  contactId: string | null;
  openWork: { id: string; title: string; due: string | null }[];
  /** All the open work; more than the rows when only the top ones came. */
  openCount: number;
  nextMeeting: { id: string | null; title: string; when: string } | null;
  /** An unknown sender's company: "Fjordline Ferries, 4 people". */
  companyPeople: number | null;
};

/** The email's task as the Task view and Details show it. */
export type V4PanelTask = {
  id: string;
  title: string;
  done: boolean;
  /** "To do"; null when Tasks doesn't know the task (yet). */
  status: string | null;
  /** "Fri 28 Nov" (Task), "Fri" (Details). */
  due: string | null;
  dueShort: string | null;
  assignee: { name: string; you: boolean } | null;
  project: string | null;
  /** A reply came after the task was made: the card's "New reply". */
  newReplyAtMs: number | null;
  /** Made while offline; it goes to Tasks when you're back online. */
  offline: boolean;
};

/** Everything the email touches (Details, 45 a). */
export type V4PanelFacts = {
  task: V4PanelTask | null;
  project: { name: string; emails: number | null } | null;
  people: { name: string; email: string; kind: "Contact" | "Teammate" }[];
  event: { title: string; when: string } | null;
  /** The note linked to the email; its id opens it in Note. */
  note: { id: string | null; title: string } | null;
  chat: { channel: string; excerpt: string; when: string } | null;
  /** Only when an agent acted (MV4-11 writes the agents line). */
  history: { label: string; when: string; agent: boolean }[];
};

export const NO_FACTS: V4PanelFacts = {
  task: null,
  project: null,
  people: [],
  event: null,
  note: null,
  chat: null,
  history: [],
};

const AUTOMATED_LOCAL =
  /^(no-?reply|do-?not-?reply|notifications?|notify|updates?|receipts?|alerts?|news(letter)?|mailer(-daemon)?|bounces?|digest)([+._-].*)?$/i;

/** A no-reply or bulk address, or mail the inbox files as Notifications or Newsletters. */
export function isAutomatedSender(email: string, row?: Pick<MailThreadRow, "tab"> | null): boolean {
  const local = email.split("@")[0] ?? "";
  if (AUTOMATED_LOCAL.test(local)) return true;
  return row?.tab === "notifications" || row?.tab === "newsletters";
}

/** Mail providers anyone can sign up to: sharing one says nothing about a company. */
const FREE_MAIL =
  /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|pm|gmx|fastmail|hey|zoho|mail|yandex)\./;

/** "Your team" when the address shares your accounts' own domain, "Client" for another
 *  company's; null on a free mail provider, where the domain names no company. */
export function companyKindFor(
  email: string,
  selfAddresses: readonly string[],
): "client" | "team" | null {
  const theirs = strictDomain(email);
  if (!theirs || FREE_MAIL.test(theirs)) return null;
  const mine = new Set(selfAddresses.map(strictDomain).filter((d) => d && !FREE_MAIL.test(d)));
  return mine.has(theirs) ? "team" : "client";
}

/** The address is on one of your accounts' own domains (never a free mail provider's). */
export function isOwnDomain(email: string, selfAddresses: readonly string[]): boolean {
  const theirs = strictDomain(email);
  if (!theirs || FREE_MAIL.test(theirs)) return false;
  return selfAddresses.some((a) => strictDomain(a) === theirs);
}

/** A plain address: one @, no quotes, spaces or brackets, a dotted domain. */
const PLAIN_ADDRESS =
  /^[^\s@"<>()\\,;:]+@([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)$/;

/** The domain of a plain address, lower-cased; "" for anything else (a second @, quotes,
 *  spaces), so an odd address never counts as yours or names a company. */
function strictDomain(address: string): string {
  return PLAIN_ADDRESS.exec(address.trim().toLowerCase())?.[1] ?? "";
}

/** Contacts' facts as Contact shows them (the who-card's read and the side panel's). */
export function personFromContacts(
  sender: { name: string; email: string },
  who: MailWho,
  detail: Pick<MailContactDetail, "tasks" | "meetings"> | null,
  self: readonly string[],
): V4PanelPerson {
  const meeting = detail?.meetings[0] ?? null;
  const next = meeting
    ? { id: meeting.id, title: meeting.title, when: meeting.when }
    : who.nextMeeting
      ? { id: null, title: "Next meeting", when: who.nextMeeting }
      : null;
  return {
    name: who.name || sender.name || sender.email,
    email: sender.email,
    role: who.role,
    company: who.company,
    companyKind: who.company ? companyKindFor(sender.email, self) : null,
    contact: true,
    automated: false,
    contactId: who.contactId,
    openWork: detail?.tasks ?? [],
    openCount: detail ? detail.tasks.length : who.openTasks,
    nextMeeting: next,
    companyPeople: null,
  };
}

/** A sender Contacts doesn't know: a person to add, or an automated sender. */
export function strangerFrom(
  sender: { name: string; email: string },
  row: Pick<MailThreadRow, "tab"> | null,
): V4PanelPerson {
  return {
    name: sender.name.trim() || sender.email,
    email: sender.email,
    role: null,
    company: null,
    companyKind: null,
    contact: false,
    automated: isAutomatedSender(sender.email, row),
    contactId: null,
    openWork: [],
    openCount: 0,
    nextMeeting: null,
    companyPeople: null,
  };
}

/** The real modules' facts about the email: its links, with the linked task from Tasks.
 *  Null with no links. A project's email count, an event's time, the chat and History
 *  aren't in the links yet (the spec's Engine lane). */
export function factsFromLinks(
  links: readonly MailThreadLink[],
  taskFor: ((taskId: string) => MailTaskDetail | null) | undefined,
): V4PanelFacts | null {
  if (links.length === 0) return null;
  const of = (type: string) => links.filter((l) => l.entity.type === type);
  const label = (l: MailThreadLink | undefined, fallback: string) => l?.entity.label ?? fallback;
  const t = of("task")[0];
  // `l` links a project as Tasks' `bucket`; the registry calls it `project`.
  const project = of("project")[0] ?? of("bucket")[0];
  const event = of("calendar_event")[0];
  const note = of("note")[0];
  return {
    ...NO_FACTS,
    task: t ? taskFromTasks(t, taskFor?.(t.entity.id) ?? null) : null,
    project: project ? { name: label(project, "Project"), emails: null } : null,
    people: of("contact").map((l) => ({
      name: label(l, "Contact"),
      email: l.entity.id,
      kind: "Contact" as const,
    })),
    event: event ? { title: label(event, "Event"), when: "" } : null,
    note: note ? { id: note.entity.id, title: label(note, "Note") } : null,
  };
}

function taskFromTasks(link: MailThreadLink, detail: MailTaskDetail | null): V4PanelTask {
  return {
    id: link.entity.id,
    title: detail?.title ?? link.entity.label ?? "Task",
    done: detail?.done ?? false,
    status: detail?.status ?? null,
    due: detail?.due ?? null,
    dueShort: detail?.due ?? null,
    assignee: detail?.assignee ?? null,
    project: detail?.project ?? null,
    newReplyAtMs: null,
    offline: false,
  };
}

/**
 * A write the server refused because you may not make it here (no edit access to the
 * module, a row-level security refusal), not because the module didn't answer. Read
 * from the words, not Postgres' 42501 alone: Tasks' assign op also raises 42501 about
 * the teammate ("Viewers can't be assigned tasks."), which isn't about you.
 */
export function isPermissionRefusal(err: unknown): boolean {
  const e = err as { message?: unknown } | null;
  const m = (typeof err === "string" ? err : typeof e?.message === "string" ? e.message : "")
    .toLowerCase()
    .replace(/’/g, "'");
  return (
    m.includes("edit access") ||
    m.includes("row-level security") ||
    m.includes("permission denied") ||
    m.includes("don't have access") ||
    m.includes("do not have access")
  );
}

/** "Ana: “Could we see two more crops…?”": the newest message's first sentence, by
 *  whoever sent it ("You" when it was you). */
export function excerptOf(
  row: Pick<MailThreadRow, "snippet" | "senders"> | null,
  self: readonly string[],
): string | null {
  const text = row?.snippet?.trim();
  if (!row || !text) return null;
  const first = text.match(/^.*?[.?!](\s|$)/)?.[0]?.trim() ?? text;
  const by = row.senders.at(-1);
  if (!by) return `“${first}”`;
  const mine = self.some((a) => a.toLowerCase() === by.email.toLowerCase());
  return `${mine ? "You" : firstName(by.name || by.email)}: “${first}”`;
}

/** The person's conversations for Contact: newest first, the open one left out when
 *  they're a contact (it is on screen), kept for an unknown or automated sender. */
export function recentWith(
  rows: readonly MailThreadRow[],
  openThreadId: string | null,
  keepOpen: boolean,
): MailThreadRow[] {
  // A reply saved apart from its conversation ("Re: …" in Drafts) is that conversation,
  // so it never shows as a second row beside it.
  const topics = new Set(
    rows.filter((r) => r.mailboxRole !== "drafts").map((r) => subjectKey(r.subject)),
  );
  const sorted = [...rows]
    .filter((r) => r.mailboxRole !== "drafts" || !topics.has(subjectKey(r.subject)))
    .sort((a, b) => b.lastDateMs - a.lastDateMs);
  if (keepOpen) return sorted;
  const open = rows.find((r) => r.threadId === openThreadId);
  const topic = open ? subjectKey(open.subject) : null;
  return sorted.filter((r) => r.threadId !== openThreadId && subjectKey(r.subject) !== topic);
}

/** A subject without its "Re:" and "Fwd:" prefixes, for telling a conversation apart. */
function subjectKey(subject: string): string {
  return subject
    .replace(/^\s*((re|fwd?|aw|sv)\s*:\s*)+/i, "")
    .trim()
    .toLowerCase();
}

/** How many of the rows arrived within the week before `nowMs` ("4 this week"). */
export function thisWeek(rows: readonly MailThreadRow[], nowMs: number): number {
  return rows.filter((r) => nowMs - r.lastDateMs < 7 * 24 * 3_600_000).length;
}

export type V4DayEvent = { startMs: number; endMs: number };

/**
 * "4 events, 2 h free": the events on the day and the whole free hours between 9:00 and
 * 17:00; on today, only the hours still ahead count (the frame's 15:00 has two left).
 */
export function dayNote(
  events: readonly V4DayEvent[],
  dayMs: number,
  nowMs: number,
  window: { from: number; to: number } = { from: 9, to: 17 },
): string {
  const n = events.length;
  const today = new Date(dayMs).toDateString() === new Date(nowMs).toDateString();
  const nowHour = new Date(nowMs).getHours();
  const from = today ? Math.max(window.from, Math.min(nowHour, window.to)) : window.from;
  const busy = new Array(Math.max(0, window.to - from)).fill(false) as boolean[];
  for (const e of events) {
    const s = new Date(e.startMs).getHours();
    const end = new Date(e.endMs);
    const t = end.getHours() + (end.getMinutes() > 0 ? 1 : 0);
    for (let h = Math.max(s, from); h < Math.min(t, window.to); h++) busy[h - from] = true;
  }
  const free = busy.filter((b) => !b).length;
  return `${n} ${n === 1 ? "event" : "events"}, ${free} h free`;
}

/** The hours the day grid draws: 9 to 17, stretched to hold an earlier or later event. */
export function dayHours(events: readonly V4DayEvent[]): { from: number; to: number } {
  let from = 9;
  let to = 17;
  for (const e of events) {
    from = Math.min(from, new Date(e.startMs).getHours());
    const end = new Date(e.endMs);
    to = Math.max(to, Math.min(24, end.getHours() + (end.getMinutes() > 0 ? 1 : 0)));
  }
  return { from, to };
}

/** "Tuesday 25 Nov": the Today view's heading. */
export function dayHeading(dayMs: number): string {
  const d = new Date(dayMs);
  return d
    .toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })
    .replace(",", "");
}

/** The first name, for "Open work with Ana" and "Mail with Jonas". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/** The text selected inside `root`, trimmed; "" when the selection is elsewhere. */
export function selectionIn(root: Element | null): string {
  if (typeof window === "undefined" || !root) return "";
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return "";
  const anchor = sel.anchorNode;
  if (!anchor || !root.contains(anchor)) return "";
  return sel.toString().replace(/\s+/g, " ").trim();
}

/** The markdown a note made with `n` starts with: the quote under its title line. */
export function noteBodyFor(quote: string): string {
  const q = quote.trim();
  return q ? `> ${q}` : "";
}

const DAY_MS = 24 * 3_600_000;
const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** "Today", "Fri" within the week either way, else "28 Nov". */
export function dayLabel(ms: number, nowMs: number): string {
  const days = Math.round((midnight(ms) - midnight(nowMs)) / DAY_MS);
  if (days === 0) return "Today";
  const d = new Date(ms);
  if (Math.abs(days) < 7) return d.toLocaleDateString("en-GB", { weekday: "short" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** "Fri 28 Nov". */
export function dateLong(ms: number): string {
  return new Date(ms)
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    .replace(",", "");
}

/** "9:14". */
export function clockOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

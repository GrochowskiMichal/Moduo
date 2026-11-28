// What Mail v4's Outbox says (specs/mail-v4.md §6, 17 b, 55 a; #outbox, #quit,
// #sent-late, 2a:outbox-failed), as pure functions so every case is tested without a
// DOM. The Outbox reads the compose port only: the sends still in the outbox (the
// undo window, waiting offline, scheduled with Send later, retrying) and the drafts
// whose send failed (the engine hands a failed send back to Drafts with its reason,
// and the composer calls it "In Outbox, not sent"). Rows are not conversations: their
// ids are `outbox:<outbox id>` or `outbox-draft:<draft id>`.

import type {
  MailDraftDoc,
  MailDraftRow,
  MailOutAttachment,
  MailOutboxItem,
} from "@/lib/runtime.types.mail-compose";
import type { MailSentLate, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { dayOffset, formatDate, formatTime } from "@/lib/time-format";

import { escapeHtml } from "../compose/mailto";
import type { MailRowExtras } from "./list-model";

export type V4OutboxKind = "scheduled" | "waiting" | "sending" | "failed";

export type V4Person = { name: string; email: string };

export type V4OutboxEntry = {
  /** The row's id: `outbox:<outbox id>`, or `outbox-draft:<draft id>` for a failed send. */
  id: string;
  kind: V4OutboxKind;
  outboxId: string | null;
  draftId: string | null;
  accountId: string;
  subject: string;
  to: V4Person[];
  cc: V4Person[];
  fromName: string | null;
  fromAddr: string;
  text: string;
  attachments: MailOutAttachment[];
  /** When it sends (scheduled), or when it was due (a scheduled send that failed). */
  atMs: number | null;
  /** The provider's words for a failed or retrying send. */
  error: string | null;
  /** The order: newest queued first, as the engine lists its Outbox. */
  sortMs: number;
  draft: MailDraftRow | null;
};

export const OUTBOX_ROW = "outbox:";
export const OUTBOX_DRAFT_ROW = "outbox-draft:";

/** A row id the Outbox made (never a conversation the engine knows). */
export const isOutboxRowId = (id: string | null | undefined): boolean =>
  !!id && (id.startsWith(OUTBOX_ROW) || id.startsWith(OUTBOX_DRAFT_ROW));

/** "Ana Ruiz <ana@x>" or a bare address, as a person. */
export function parsePerson(raw: string): V4Person {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(raw);
  const email = (m ? m[2]! : raw).trim();
  return { name: (m?.[1] ?? "").trim(), email };
}

const nameOf = (p: V4Person) => p.name || p.email.split("@")[0] || p.email;

const people = (list: readonly string[]) => list.filter(Boolean).map(parsePerson);

function fromDoc(doc: MailDraftDoc | null, item: MailOutboxItem | null) {
  return {
    subject: doc?.subject || item?.subject || "",
    to: people(doc?.to ?? item?.to ?? []),
    cc: people(doc?.cc ?? []),
    fromName: doc?.fromName ?? null,
    fromAddr: doc?.fromAddr ?? "",
    text: doc?.text ?? "",
    attachments: doc?.attachments ?? [],
  };
}

/** What an outbox item is now: scheduled, sending (the undo window or in flight),
 *  waiting (due and not gone: offline, or the engine is busy), or failed (retrying). */
function itemKind(
  item: MailOutboxItem,
  nowMs: number,
): { kind: V4OutboxKind; atMs: number | null } {
  const scheduled = item.scheduledForMs ?? (item.state === "scheduled" ? item.notBeforeMs : null);
  if (item.lastError) return { kind: "failed", atMs: scheduled };
  if (item.state === "in_flight") return { kind: "sending", atMs: null };
  if (scheduled !== null && scheduled > nowMs) return { kind: "scheduled", atMs: scheduled };
  if (item.notBeforeMs > nowMs) return { kind: "sending", atMs: null };
  return { kind: "waiting", atMs: scheduled };
}

/**
 * Every Outbox entry: the outbox's items (with their drafts, for the reader) and the
 * drafts whose send failed. Newest queued first; a failed one keeps its place.
 */
export function buildOutbox(
  items: readonly MailOutboxItem[],
  draftsById: ReadonlyMap<string, MailDraftRow>,
  failedDrafts: readonly MailDraftRow[],
  nowMs: number,
): V4OutboxEntry[] {
  const out: V4OutboxEntry[] = [];
  const queued = new Set<string>();
  for (const item of items) {
    const draft = item.draftId ? (draftsById.get(item.draftId) ?? null) : null;
    if (item.draftId) queued.add(item.draftId);
    const { kind, atMs } = itemKind(item, nowMs);
    out.push({
      id: `${OUTBOX_ROW}${item.id}`,
      kind,
      outboxId: item.id,
      draftId: item.draftId,
      accountId: item.accountId,
      ...fromDoc(draft?.doc ?? null, item),
      atMs,
      error: item.lastError,
      sortMs: draft?.updatedAtMs ?? item.notBeforeMs,
      draft,
    });
  }
  for (const d of failedDrafts) {
    if (!d.doc.lastError || queued.has(d.id)) continue;
    out.push({
      id: `${OUTBOX_DRAFT_ROW}${d.id}`,
      kind: "failed",
      outboxId: null,
      draftId: d.id,
      accountId: d.accountId,
      ...fromDoc(d.doc, null),
      atMs: d.doc.scheduledForMs ?? null,
      error: d.doc.lastError,
      sortMs: d.updatedAtMs,
      draft: d,
    });
  }
  return out.sort((a, b) => b.sortMs - a.sortMs);
}

// ── Times ───────────────────────────────────────────────────────────────────

const weekday = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: "short" });
const offset = (ms: number, nowMs: number) => dayOffset(ms, new Date(nowMs));

/** "9:00" today, "Wed 9:00" tomorrow, "Mon 1 Dec, 9:00" after (#outbox's chip and banner). */
export function sendsWhen(atMs: number, nowMs: number): string {
  const days = offset(atMs, nowMs);
  if (days === 0) return formatTime(atMs);
  if (days === 1) return `${weekday(atMs)} ${formatTime(atMs)}`;
  return `${weekday(atMs)} ${formatDate(atMs, new Date(nowMs))}, ${formatTime(atMs)}`;
}

/** The row's date slot: "9:00", "Tomorrow 9:00", "Mon 9:00" this week, then the date. */
export function outboxSlot(atMs: number, nowMs: number): string {
  const days = offset(atMs, nowMs);
  if (days === 0) return formatTime(atMs);
  if (days === 1) return `Tomorrow ${formatTime(atMs)}`;
  if (days > 1 && days < 7) return `${weekday(atMs)} ${formatTime(atMs)}`;
  if (days < 0 && days > -7) return `${weekday(atMs)} ${formatTime(atMs)}`;
  return formatDate(atMs, new Date(nowMs));
}

/** "Sends Mon 1 Dec, 9:00" */
export const sendsText = (atMs: number, nowMs: number) => `Sends ${sendsWhen(atMs, nowMs)}`;

/** The first recipient as the row names it: "To Ana Ruiz". */
export function outboxWho(e: Pick<V4OutboxEntry, "to" | "cc">): string {
  const first = e.to[0] ?? e.cc[0];
  return first ? `To ${nameOf(first)}` : "To no one yet";
}

/** Everyone it goes to, as the reader's message line says: "to Ana Ruiz, Tomasz Nowak". */
export function outboxRecipients(e: Pick<V4OutboxEntry, "to" | "cc">): string {
  const all = [...e.to, ...e.cc].map(nameOf);
  return all.length ? `to ${all.join(", ")}` : "to no one yet";
}

export const SENDS_WHILE_OPEN = "Sends while Moduo is open on this computer";

/** What the row and the reader say, by kind. */
export function outboxFacts(e: V4OutboxEntry, nowMs: number, offline: boolean) {
  const at = e.atMs;
  if (e.kind === "scheduled" && at !== null)
    return {
      slot: outboxSlot(at, nowMs),
      chip: { text: sendsText(at, nowMs), tone: null },
      snippet: SENDS_WHILE_OPEN,
    };
  if (e.kind === "failed")
    return {
      slot: at !== null ? outboxSlot(at, nowMs) : outboxSlot(e.sortMs, nowMs),
      chip: {
        text: at !== null ? `Couldn't send at ${formatTime(at)}` : "Couldn't send",
        tone: "warn" as const,
      },
      snippet: at !== null ? SENDS_WHILE_OPEN : firstLine(e.text),
    };
  if (e.kind === "waiting")
    return {
      slot: outboxSlot(e.sortMs, nowMs),
      chip: { text: offline ? "Waiting for connection" : "Waiting to send", tone: null },
      snippet: offline ? "Sends when you're back online" : firstLine(e.text),
    };
  return {
    slot: outboxSlot(e.sortMs, nowMs),
    chip: { text: "Sending", tone: null },
    snippet: firstLine(e.text),
  };
}

function firstLine(text: string): string {
  return (
    text
      .split(/\n+/)
      .map((l) => l.trim())
      .find(Boolean) ?? ""
  );
}

/** An entry as a list row, so the shell's list, cursor, j/k and Full work on it. */
export function outboxRow(e: V4OutboxEntry, nowMs: number): MailThreadRow {
  return {
    threadId: e.id,
    accountId: e.accountId,
    subject: e.subject,
    snippet: firstLine(e.text),
    senders: e.to.length ? e.to : e.cc,
    lastDateMs: e.atMs ?? e.sortMs ?? nowMs,
    messageCount: 1,
    unread: false,
    pinned: false,
    hasAttachments: e.attachments.length > 0,
    hasInvite: false,
    tab: "personal",
    priority: false,
    muted: false,
    snoozedUntilMs: null,
    followUpAtMs: null,
    returnReason: null,
    outboxState: null,
  };
}

/** The row's words beside the engine's facts (the shell's rows take these as extras). */
export function outboxExtras(e: V4OutboxEntry, nowMs: number, offline: boolean): MailRowExtras {
  const f = outboxFacts(e, nowMs, offline);
  return {
    who: outboxWho(e),
    when: f.slot,
    snippet: f.snippet,
    outbox: f.chip,
    still: true,
  };
}

/** The left panel's place: shown while it holds mail; "1 failed" in amber when one did. */
export function outboxPlace(entries: readonly V4OutboxEntry[]) {
  return {
    count: entries.length,
    failed: entries.filter((e) => e.kind === "failed").length,
  };
}

// ── Failures ────────────────────────────────────────────────────────────────

const AUTH = /sign[- ]?in|auth|password|credential|invalid_grant|token|reconnect|\b535\b/i;

/** "Google asked you to sign in again." for a refused sign-in, else null. */
export function authReason(error: string, who: string): string | null {
  return AUTH.test(error) ? `${who} asked you to sign in again.` : null;
}

// ── Share as a link ─────────────────────────────────────────────────────────

/** Only a web link goes into an email (never `javascript:` or `data:`). */
function webLink(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * A size failure's "Share as a link": the file leaves the email and its link joins
 * the text ("name: url") and the HTML. The name can come from someone else (a
 * forwarded file), so the HTML escapes it and the link; a link that isn't http or
 * https changes nothing (null).
 */
export function sharedLinkDoc(
  doc: MailDraftDoc,
  file: { id: string; filename: string },
  url: string,
): MailDraftDoc | null {
  if (!webLink(url)) return null;
  const href = escapeHtml(url);
  const para = `<p>${escapeHtml(file.filename)}: <a href="${href}">${href}</a></p>`;
  return {
    ...doc,
    attachments: doc.attachments.filter((f) => f.id !== file.id),
    text: `${doc.text}\n\n${file.filename}: ${url}`,
    html: doc.html ? `${doc.html}${para}` : doc.html,
  };
}

// ── Late ────────────────────────────────────────────────────────────────────

/** "40 min", "2 h", "1 h 20 min", "2 days". */
export function lateBy(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return `${mins} min`;
  if (mins < 24 * 60) {
    const h = Math.floor(mins / 60);
    const rest = mins % 60;
    return rest ? `${h} h ${rest} min` : `${h} h`;
  }
  const days = Math.round(mins / (24 * 60));
  return `${days} ${days === 1 ? "day" : "days"}`;
}

const LATE_WHY: Record<MailSentLate["why"], string> = {
  asleep: "your computer was asleep",
  closed: "Moduo was closed",
  offline: "you were offline",
};

/** "Sent 40 min late" (the row's flag). */
export const lateShort = (late: MailSentLate) =>
  `Sent ${lateBy(late.sentAtMs - late.scheduledForMs)} late`;

/** "Sent 40 min late: your computer was asleep at 9:00. It went at 9:40." */
export function lateNote(late: MailSentLate): string {
  const due = late.scheduledForMs;
  const sent = late.sentAtMs;
  const sameDay = dayOffset(sent, new Date(due)) === 0;
  const went = sameDay
    ? `It went at ${formatTime(sent)}.`
    : `It went on ${weekday(sent)} at ${formatTime(sent)}.`;
  return `${lateShort(late)}: ${LATE_WHY[late.why]} at ${formatTime(due)}. ${went}`;
}

// ── Quitting (55 a) ─────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

/** The scheduled emails due in the next 24 hours, soonest first: quitting asks about them. */
export function quitDue(entries: readonly V4OutboxEntry[], nowMs: number): V4OutboxEntry[] {
  return entries
    .filter((e) => e.kind === "scheduled" && e.atMs !== null && e.atMs <= nowMs + DAY_MS)
    .sort((a, b) => (a.atMs ?? 0) - (b.atMs ?? 0));
}

/** "9:00 tomorrow", "18:00 today". */
function dueWhen(atMs: number, nowMs: number): string {
  const days = offset(atMs, nowMs);
  const day = days <= 0 ? "today" : days === 1 ? "tomorrow" : weekday(atMs);
  return `${formatTime(atMs)} ${day}`;
}

/** "1 email is scheduled for 9:00 tomorrow. It sends when you next open Moduo." */
export function quitLine(due: readonly V4OutboxEntry[], nowMs: number): string {
  const first = due[0]?.atMs;
  if (first == null) return "";
  if (due.length === 1)
    return `1 email is scheduled for ${dueWhen(first, nowMs)}. It sends when you next open Moduo.`;
  return `${due.length} emails are scheduled, the first for ${dueWhen(first, nowMs)}. They send when you next open Moduo.`;
}

/** A due email in the question: "Re: Invoice 2026-114 for the Fjordline shoot, to Marco Bellini". */
export function quitItem(e: V4OutboxEntry): string {
  const first = e.to[0] ?? e.cc[0];
  return first ? `${e.subject || "(no subject)"}, to ${nameOf(first)}` : e.subject;
}

/** ", to Marco Bellini": the part of the item that stays in view. */
export function quitTo(e: V4OutboxEntry): string {
  const first = e.to[0] ?? e.cc[0];
  return first ? `, to ${nameOf(first)}` : "";
}

/** The due time beside it: "Wed 9:00". */
export const quitMeta = (atMs: number) => `${weekday(atMs)} ${formatTime(atMs)}`;

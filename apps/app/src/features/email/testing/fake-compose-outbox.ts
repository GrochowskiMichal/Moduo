// The v4 world's Outbox (specs/mail-v4.md §6, MV4-7) for the fixture compose port:
// `#outbox`'s two scheduled replies (Ana on Monday 9:00, Marco tomorrow 9:00),
// 2a:outbox-failed (Marco's failed at 9:00: Google asked to sign in again), `#quit`
// (only Marco's, due within a day), `#offline`'s reply waiting for a connection and
// a long Outbox. Times land on the clock's own local day, like the v4 mailbox.

import type { MailDraftRow, MailOutboxItem } from "@/lib/runtime.types.mail-compose";

import { NW, V4_PEOPLE } from "./v4-conversations";

export const V4_OUTBOX_SCENARIOS = ["outbox", "outboxFailed", "outboxLong", "quit"] as const;

type Seed = {
  id: string;
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  /** (day offset, hour) on the clock's local day. */
  at: [number, number];
  /** Saved this long ago: the Outbox lists the newest queued first. */
  agoMin: number;
  threadId?: string;
};

const who = (key: keyof typeof V4_PEOPLE) => {
  const p = V4_PEOPLE[key] as { name: string; email: string };
  return `${p.name} <${p.email}>`;
};

const ANA: Seed = {
  id: "o1",
  to: [who("ana")],
  cc: [who("tom")],
  subject: "Re: Spring campaign: hero photos and the launch date",
  text: "Hi Ana,\n\nTwo crops attached: square for social, wide for the terminal screens.\n\nMaciej\nNorthwind Studio",
  at: [6, 9],
  agoMin: 10,
  threadId: "v4:t1",
};

const MARCO: Seed = {
  id: "o2",
  to: [who("marco")],
  subject: "Re: Invoice 2026-114 for the Fjordline shoot",
  text: "Hi Marco,\n\nPaid today, thanks for the quick turnaround on the shoot.\n\nMaciej",
  at: [1, 9],
  agoMin: 30,
};

const LONG_PEOPLE = ["sam", "priya", "dana", "jonas", "mia", "ana", "marco", "tom"] as const;

function longSeeds(): Seed[] {
  return Array.from({ length: 24 }, (_, i) => ({
    id: `ol${i + 1}`,
    to: [who(LONG_PEOPLE[i % LONG_PEOPLE.length]!)],
    subject:
      i === 0
        ? "Re: Kestrel Labs × Northwind Studio: final scope, timeline, payment terms and the signed statement of work, with the March milestones"
        : `Re: Weekly check-in ${i + 1}: the notes from Thursday and what's next`,
    text: "Hi,\n\nNotes from Thursday attached, with what's next for the coming week.\n\nMaciej",
    at: [1 + (i % 6), 8 + (i % 9)] as [number, number],
    agoMin: 40 + i,
  }));
}

function dayAt(nowMs: number, [day, hour]: [number, number]): number {
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, hour, 0).getTime();
}

function draftOf(s: Seed, nowMs: number, over: Partial<MailDraftRow["doc"]> = {}): MailDraftRow {
  const html = s.text
    .split("\n\n")
    .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return {
    id: `draft-v4-${s.id}`,
    accountId: NW,
    threadId: s.threadId ?? null,
    updatedAtMs: nowMs - s.agoMin * 60_000,
    serverUid: null,
    queued: true,
    doc: {
      messageId: `<draft-v4-${s.id}@moduo.local>`,
      fromName: "Maciej",
      fromAddr: "maciej@northwind.studio",
      to: s.to,
      cc: s.cc ?? [],
      bcc: [],
      subject: s.subject,
      text: s.text,
      html,
      inReplyTo: null,
      references: [],
      attachments: [],
      lastError: null,
      ...over,
    },
  };
}

function schedule(
  s: Seed,
  nowMs: number,
  drafts: Map<string, MailDraftRow>,
  outbox: Map<string, MailOutboxItem>,
) {
  const draft = draftOf(s, nowMs);
  const atMs = dayAt(nowMs, s.at);
  drafts.set(draft.id, draft);
  outbox.set(`out-v4-${s.id}`, {
    id: `out-v4-${s.id}`,
    accountId: NW,
    draftId: draft.id,
    subject: s.subject,
    to: s.to,
    state: "scheduled",
    attempts: 0,
    lastError: null,
    notBeforeMs: atMs,
    scheduledForMs: atMs,
  });
}

/** Seeds the scenario's Outbox; answers whether the port starts offline. */
export function seedV4Outbox(
  scenario: ReadonlySet<string>,
  drafts: Map<string, MailDraftRow>,
  outbox: Map<string, MailOutboxItem>,
  nowMs: number,
): { offline: boolean } {
  if (scenario.has("quit")) schedule(MARCO, nowMs, drafts, outbox);
  if (scenario.has("outbox") || scenario.has("outboxFailed")) schedule(ANA, nowMs, drafts, outbox);
  if (scenario.has("outbox")) schedule(MARCO, nowMs, drafts, outbox);
  if (scenario.has("outboxFailed")) {
    // The engine hands a failed send back to Drafts with its reason and its time.
    const failed = draftOf(MARCO, nowMs, {
      lastError: "Authentication failed: sign in again (invalid_grant)",
      scheduledForMs: dayAt(nowMs, [0, 9]),
    });
    drafts.set(failed.id, { ...failed, queued: false });
  }
  if (scenario.has("outboxLong")) for (const s of longSeeds()) schedule(s, nowMs, drafts, outbox);
  if (!scenario.has("offline")) return { offline: false };
  // First run offline (2a:first-offline): no account, so nothing waits to send.
  if (scenario.has("noAccount")) return { offline: true };
  // `#offline`: the reply to Ana waits for a connection (sent at 10:50, before going offline).
  const draft = draftOf({ ...ANA, id: "off1" }, nowMs);
  drafts.set(draft.id, draft);
  outbox.set("out-v4-off1", {
    id: "out-v4-off1",
    accountId: NW,
    draftId: draft.id,
    subject: ANA.subject,
    to: ANA.to,
    state: "pending",
    attempts: 1,
    lastError: null,
    notBeforeMs: nowMs - 30 * 60_000,
  });
  return { offline: true };
}

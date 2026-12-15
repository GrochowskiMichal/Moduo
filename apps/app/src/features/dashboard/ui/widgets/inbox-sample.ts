// HW-18 — Inbox's sample mail (the studio's CONTENT: busy, few, zero), as the
// engine's own rows relative to a given "now", for the stories, the fit check
// and the gallery's preview.

import type { MailHomeSnapshot } from "@/features/email/home-source";
import { mailViewKey } from "@/lib/runtime.types";
import type { MailAccount, MailThreadRow } from "@/lib/runtime.types.mail-engine";

const HOUR = 3_600_000;
const INBOX_KEY = mailViewKey({ kind: "unified", role: "inbox" });

const WORK: MailAccount = {
  id: "work",
  address: "maja@northwind.studio",
  displayName: "Work",
  provider: "gmail",
  hue: 250,
  syncState: "idle",
  backfillProgress: null,
  lastError: null,
};
const PERSONAL: MailAccount = {
  ...WORK,
  id: "personal",
  address: "maja.k@fastmail.com",
  displayName: "Personal",
  provider: "imap",
  hue: 150,
};

type Sample = {
  name: string;
  email: string;
  auto?: boolean;
  count?: number;
  subject: string;
  snippet: string;
  /** Hours before "now". */
  ago: number;
  files?: boolean;
  invite?: boolean;
  personal?: boolean;
};

const UNREAD: readonly Sample[] = [
  {
    name: "Jonas Schmidt",
    email: "jonas@northwind.com",
    count: 3,
    subject: "Re: Revised scope, two small notes",
    snippet:
      'Looks good overall. Two things before I sign: the March milestone should say "draft", not "final", and can we move the review call to Thursday?',
    ago: 0.1,
  },
  {
    name: "Ana Nowak",
    email: "ana@studio.pl",
    subject: "Q1 hiring plan comments",
    snippet:
      "I left comments on the second tab. Short version: one designer in January, the engineer can wait until we know the February numbers.",
    ago: 0.3,
    files: true,
  },
  {
    name: "Stripe",
    email: "invoices@stripe.com",
    auto: true,
    subject: "Your November invoice is ready",
    snippet:
      "Invoice INV-2026-1184 for 49.00 EUR is now available. It will be charged to the card ending 4242 on 1 December.",
    ago: 0.8,
  },
  {
    name: "Marta Kowalczyk",
    email: "marta@kowalczyk.design",
    count: 2,
    subject: "Logo files, round two",
    snippet:
      "Here are the four directions we talked about. I like the second one most, but the third works better small. Your call!",
    ago: 20,
    files: true,
  },
  {
    name: "Lisbon Hotel",
    email: "stay@lisbonhotel.pt",
    subject: "Your booking request",
    snippet:
      "Thank you for choosing us. Your request for 20 to 23 December is confirmed; check-in is from 15:00.",
    ago: 22,
    personal: true,
  },
  {
    name: "Tomasz Lewandowski",
    email: "tomasz@lewandowski.pl",
    subject: "Coffee next week?",
    snippet:
      "I'm in town Tuesday to Thursday. Want to catch up? Anywhere near the old office works for me.",
    ago: 50,
    personal: true,
  },
  {
    name: "Figma",
    email: "comments@figma.com",
    auto: true,
    subject: "3 new comments on Home widgets",
    snippet:
      'Ana Nowak and 2 others commented on Home widgets: "Can the clock face go darker at night?"',
    ago: 52,
  },
  {
    name: "Northwind Holdings",
    email: "office@northwind.com",
    count: 4,
    subject: "Kick-off agenda for January",
    snippet:
      "Attached is the draft agenda. Please add anything we missed by Friday so we can send it to the wider team.",
    ago: 74,
    files: true,
    invite: true,
  },
  {
    name: "Łukasz Wiśniewski",
    email: "lukasz@wisniewski.pl",
    subject: "Faktury za październik i listopad",
    snippet:
      "Dzień dobry, w załączeniu przesyłam faktury za październik i listopad. Proszę o potwierdzenie otrzymania.",
    ago: 98,
    files: true,
  },
  {
    name: "Cloudflare",
    email: "noreply@cloudflare.com",
    auto: true,
    subject: "Domain renewal in 30 days",
    snippet: "moduo.app renews on 8 January for 10.11 USD. Auto-renew is on; no action is needed.",
    ago: 122,
  },
];

const BACK: readonly (Sample & { at: number })[] = [
  {
    name: "Paulina Zielińska",
    email: "paulina@zielinska.pl",
    count: 2,
    subject: "Contract for the January workshop",
    snippet:
      "Attaching the signed contract. Let me know if the invoice should go to the company or to me.",
    ago: 30,
    files: true,
    at: 4,
  },
  {
    name: "Ana Nowak",
    email: "ana@studio.pl",
    count: 5,
    subject: "Offsite venues shortlist",
    snippet:
      "Three options left. The second one has the big kitchen and a garden, but it's an hour out of town.",
    ago: 40,
    at: 6,
  },
];

const WAIT: readonly (Sample & { remind: number })[] = [
  {
    name: "Jonas Schmidt",
    email: "jonas@northwind.com",
    subject: "Signed contract",
    snippet:
      "Hi Jonas, attaching the contract with the changes from Monday. Could you sign and send it back this week?",
    ago: 72,
    remind: -1,
  },
  {
    name: "Marta Kowalczyk",
    email: "marta@kowalczyk.design",
    subject: "Final logo files",
    snippet:
      "Thanks for round two! Could you send the final files in SVG and PNG once you've made the last tweak?",
    ago: 120,
    remind: 48,
  },
  {
    name: "Lisbon Hotel",
    email: "stay@lisbonhotel.pt",
    subject: "Early check-in on the 20th",
    snippet:
      "Hello, we land at 10:00. Would an early check-in be possible? We're happy to pay the fee.",
    ago: 1,
    remind: 72,
    personal: true,
  },
];

function row(s: Sample, i: number, nowMs: number, over: Partial<MailThreadRow>): MailThreadRow {
  return {
    threadId: `${over.tab ?? "t"}-${i}-${s.email}`,
    accountId: s.personal ? PERSONAL.id : WORK.id,
    subject: s.subject,
    snippet: s.snippet,
    senders: [{ name: s.name, email: s.email }],
    lastDateMs: nowMs - s.ago * HOUR,
    messageCount: s.count ?? 1,
    unread: true,
    pinned: false,
    hasAttachments: !!s.files,
    hasInvite: !!s.invite,
    tab: s.auto ? "notifications" : "personal",
    priority: false,
    muted: false,
    snoozedUntilMs: null,
    ...over,
  };
}

export type InboxSampleOptions = {
  nowMs: number;
  unread?: number;
  back?: number;
  wait?: number;
  /** The true unread count, past the rows (busy inboxes). */
  unreadTotal?: number;
  twoAccounts?: boolean;
  longNames?: boolean;
  noSnippets?: boolean;
};

const LONG = "Alexandra Konstantinidou-Whitfield";

/** A snapshot as the engine would give it: `unread` rows of the busy inbox, and so on. */
export function inboxSample(o: InboxSampleOptions): MailHomeSnapshot {
  const n = o.unread ?? UNREAD.length;
  const tweak = (s: Sample): Sample => ({
    ...s,
    name: o.longNames ? `${LONG} ${s.name}` : s.name,
    subject: o.longNames ? `${s.subject}, with a much longer subject than usual` : s.subject,
    snippet: o.noSnippets ? "" : s.snippet,
  });
  const unread = Array.from({ length: n }, (_, i) => {
    const s = UNREAD[i % UNREAD.length]!;
    const ago = s.ago + Math.floor(i / UNREAD.length) * 7 * 24;
    return row(tweak({ ...s, ago }), i, o.nowMs, {});
  });
  const back = BACK.slice(0, o.back ?? BACK.length).map((s, i) =>
    row(tweak(s), i, o.nowMs, {
      tab: "personal",
      unread: false,
      threadId: `back-${i}`,
      snoozedUntilMs: o.nowMs + s.at * HOUR,
    }),
  );
  const wait = WAIT.slice(0, o.wait ?? WAIT.length).map((s, i) =>
    row(tweak(s), i, o.nowMs, {
      unread: false,
      threadId: `wait-${i}`,
      senders: [{ name: "Maja", email: WORK.address }],
      to: [{ name: s.name, email: s.email }],
      followUpAtMs: o.nowMs + s.remind * HOUR,
    }),
  );
  return {
    web: false,
    accounts: o.twoAccounts ? [WORK, PERSONAL] : [WORK],
    counts: { byViewKey: { [INBOX_KEY]: o.unreadTotal ?? n }, badge: o.unreadTotal ?? n },
    inbox: unread,
    snoozed: back,
    followups: wait,
  };
}

/** A whole-tile state: the web, no account, the first sync, or an account's trouble. */
export function inboxStateSample(
  kind: "web" | "connect" | "first" | "reconnect" | "error" | "offline",
  nowMs: number,
): MailHomeSnapshot {
  if (kind === "web") return { ...inboxSample({ nowMs }), web: true, accounts: [] };
  if (kind === "connect")
    return { web: false, accounts: [], counts: null, inbox: [], snoozed: [], followups: [] };
  if (kind === "first")
    return {
      web: false,
      accounts: [{ ...WORK, syncState: "first_sync" }],
      counts: null,
      inbox: [],
      snoozed: [],
      followups: [],
    };
  const busy = inboxSample({ nowMs, twoAccounts: true });
  const syncState = kind === "offline" ? "offline" : kind;
  return {
    ...busy,
    accounts:
      kind === "offline"
        ? busy.accounts.map((a) => ({ ...a, syncState }))
        : [busy.accounts[0]!, { ...busy.accounts[1]!, syncState }],
  };
}

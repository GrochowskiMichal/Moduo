// What r / a / f / c open with (moved out of `mail-page.tsx`): who a reply goes to (W5),
// one Re: or Fwd: (W19), and the original riding along as a quote or the forwarded
// block (W2).

import type { MailAccount, MailMessage, MailThread } from "@/lib/runtime.types.mail-engine";

import { forwardSubject, replySubject } from "../compose";
import { personEntry } from "../compose/address-list";
import { FILES_LEFT_OUT, forwardQuote, originalFiles, replyQuote } from "../compose/quote";
import type { ComposeKind, ComposeOpenSpec } from "../compose/session";

type Person = { name: string; email: string };

/** Reply all's Cc: everyone else on the message, minus you and who it already goes to. */
function replyAllCc(
  target: MailMessage,
  fromMe: boolean,
  mine: (p: Person) => boolean,
  toSet: ReadonlySet<string>,
): string {
  const seen = new Set<string>();
  const cc = [...(fromMe ? [] : target.to), ...target.cc].filter((p) => {
    const e = p.email.toLowerCase();
    if (mine(p) || toSet.has(e) || seen.has(e)) return false;
    seen.add(e);
    return true;
  });
  return cc.map(personEntry).join(", ");
}

/**
 * Who a reply goes to (W5): the message's sender, or, when that's you, the people you
 * wrote to; reply all adds everyone else on it, minus every address you own.
 */
function replyRecipients(kind: ComposeKind, target: MailMessage | null, self: ReadonlySet<string>) {
  if (!target || kind === "new" || kind === "forward") return { to: "", cc: "" };
  const mine = (p: Person) => self.has(p.email.toLowerCase());
  const fromMe = mine(target.from);
  const to = fromMe ? target.to.filter((p) => !mine(p)) : [target.from];
  const toSet = new Set(to.map((p) => p.email.toLowerCase()));
  const toLine = (fromMe && to.length === 0 ? [target.from] : to).map(personEntry).join(", ");
  if (kind === "reply") return { to: toLine, cc: "" };
  return { to: toLine, cc: replyAllCc(target, fromMe, mine, toSet) };
}

export type ComposeSpecOpts = {
  /** Every address you own (each account and alias), for who a reply goes to (W5). */
  self?: readonly string[];
  /** Mail v4: the original rides along as the quote or the forwarded block (W2). */
  quote?: boolean;
};

/** The newest message (or the one picked) and the one a reply answers. */
function pickMessages(thread: MailThread | null, self: ReadonlySet<string>, messageId?: string) {
  const messages = thread?.messages ?? [];
  const picked = messageId ? messages.find((m) => m.id === messageId) : undefined;
  const last = picked ?? messages.at(-1) ?? null;
  // r goes to the newest message that isn't yours (else the newest, to whom you wrote).
  const target =
    picked ?? [...messages].reverse().find((m) => !self.has(m.from.email.toLowerCase())) ?? last;
  return { last, target };
}

/** One Re: or Fwd: (W19); a new message starts blank. */
function subjectFor(kind: ComposeKind, thread: MailThread | null): string {
  if (!thread) return "";
  return kind === "forward" ? forwardSubject(thread.row.subject) : replySubject(thread.row.subject);
}

/** A reply threads on the newest message; a forward and a new message start their own. */
function threadingFor(kind: ComposeKind, thread: MailThread | null, last: MailMessage | null) {
  if (kind === "forward" || last === null)
    return { threadId: null, inReplyTo: null, references: [] as string[] };
  return {
    threadId: thread?.row.threadId ?? null,
    inReplyTo: last.messageId,
    // MailMessage has no References header yet (engine lane): the parent's id alone.
    references: [last.messageId],
  };
}

/** Mail v4's quote (a reply) or forwarded block (a forward), and what it leaves out. */
function quoteFor(
  kind: ComposeKind,
  thread: MailThread | null,
  picks: { last: MailMessage | null; target: MailMessage | null },
  quote: boolean | undefined,
): Pick<ComposeOpenSpec, "quote" | "notice"> {
  const { last, target } = picks;
  if (!quote || !last || kind === "new") return {};
  if (kind !== "forward") return { quote: replyQuote(target ?? last) };
  return {
    quote: forwardQuote(last, thread?.row.subject ?? ""),
    // A forward can't carry the original's files yet (no port re-stages them).
    ...(originalFiles(last) > 0 ? { notice: FILES_LEFT_OUT } : {}),
  };
}

/** What a reply, reply-all, forward or new message opens with. */
export function composeSpec(
  kind: ComposeKind,
  thread: MailThread | null,
  account: MailAccount,
  /** A message's own reply / forward (the reader's per-message actions); else the newest. */
  messageId?: string,
  opts: ComposeSpecOpts = {},
): ComposeOpenSpec {
  // `c` with a thread open starts a fresh message from that account, not a reply.
  const from = kind === "new" ? null : thread;
  const self = new Set([account.address, ...(opts.self ?? [])].map((a) => a.toLowerCase()));
  const picks = pickMessages(from, self, messageId);
  const threading = threadingFor(kind, from, picks.last);
  return {
    kind,
    accountId: account.id,
    threadId: threading.threadId,
    fromAddr: account.address,
    fromName: account.displayName || null,
    ...replyRecipients(kind, picks.target, self),
    bcc: "",
    subject: subjectFor(kind, from),
    bodyHtml: "",
    inReplyTo: threading.inReplyTo,
    references: threading.references,
    attachments: [],
    fromInbox: from !== null,
    ...quoteFor(kind, from, picks, opts.quote),
  };
}

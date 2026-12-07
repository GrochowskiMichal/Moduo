// Follow-up reply-clearing (EM-6, AC7; macro-followup-baseline). Pure rule, the
// twin of `counterpart_replied` in apps/desktop/src-tauri/src/mail/host/reader.rs:
// a follow-up clears when a REPLY comes, and a reply is a message that
//  - is incoming (not your own outgoing mail, which covers send-as aliases),
//  - is not from one of your own addresses (any connected account, any case),
//  - reached the server after the follow-up was armed (its arrival time, never
//    the sender-controlled Date header), and
//  - was not already in the thread when it was armed (the baseline).
// No I/O here.

/** One thread message, reduced to what the rule needs. */
export type FollowUpMessage = {
  /** Stable message identity (the engine's ext id), as stored in the baseline. */
  id: string;
  fromEmail: string;
  /** When the server received it (IMAP INTERNALDATE); null = unknown, never a reply. */
  arrivedAtMs: number | null;
  /** In Sent or Drafts: your own mail, whatever address it was sent from. */
  outgoing?: boolean;
};

/** The `followup:<thread>` value. Older builds wrote no baseline. */
export type FollowUpValue = { dueMs: number; armedAtMs: number; baseline: string[] };

/** Parses a `followup:<thread>` value, old or new shape; null when unreadable. */
export function readFollowUp(raw: string): FollowUpValue | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null) return null;
  const { dueMs, armedAtMs, baseline = [] } = v as Record<string, unknown>;
  if (!Number.isInteger(dueMs) || !Number.isInteger(armedAtMs)) return null;
  if (!Array.isArray(baseline) || !baseline.every((id) => typeof id === "string")) return null;
  return { dueMs: dueMs as number, armedAtMs: armedAtMs as number, baseline };
}

/** True when a reply (see the rule above) has come since the follow-up was armed. */
export function followUpClearedByReply(args: {
  messages: FollowUpMessage[];
  /** The user's own addresses across all connected accounts, any case. */
  selfAddresses: string[];
  /** When the follow-up was set; a reply must arrive later. Null = any arrival counts. */
  armedAtMs: number | null;
  /** Message ids already in the thread when armed; none of them is a reply. */
  baseline?: string[];
}): boolean {
  const self = new Set(args.selfAddresses.map((a) => a.trim().toLowerCase()).filter(Boolean));
  const before = new Set(args.baseline ?? []);
  return args.messages.some((m) => {
    if (m.outgoing) return false;
    const from = m.fromEmail.trim().toLowerCase();
    if (!from || self.has(from)) return false; // self-reply never clears (AC7)
    if (m.arrivedAtMs == null || before.has(m.id)) return false;
    return args.armedAtMs == null || m.arrivedAtMs > args.armedAtMs;
  });
}

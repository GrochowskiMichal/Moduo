// Call 163 on the fixture engine (the `v4` world): Follow-ups' Suggested, the rule the
// engine lane's `followUpSuggestions` keeps. You wrote last, nobody has written since
// for 3 days or more, your message is from the last 30 days, the conversation has one to
// four other people, nobody in it is a list or an automated sender, it has no reminder
// and it isn't in Deleted, Spam or Drafts. The `v4` world has two: Marco's quote and the
// Kestrel checklist.

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { ThreadState } from "./fake-engine";

const DAY_MS = 86_400_000;
/** Up to this many other people is "a small group". */
const SMALL_GROUP = 4;

function suggested(t: ThreadState, me: string | undefined, nowMs: number): boolean {
  if (!me || t.row.followUpAtMs != null) return false;
  if (t.role === "trash" || t.role === "spam" || t.role === "drafts") return false;
  if (t.row.tab === "newsletters" || t.row.tab === "notifications") return false;
  const sorted = [...t.messages].sort((a, b) => a.dateMs - b.dateMs);
  const last = sorted.at(-1);
  if (!last || last.fromEmail.toLowerCase() !== me) return false;
  const age = nowMs - last.dateMs;
  if (age < 3 * DAY_MS || age > 30 * DAY_MS) return false;
  if (sorted.some((m) => m.listUnsubscribe || m.autoSubmitted || m.precedence === "bulk"))
    return false;
  const others = new Set(
    sorted.flatMap((m) => [m.fromEmail, ...m.to, ...(m.cc ?? [])]).map((a) => a.toLowerCase()),
  );
  others.delete(me);
  return others.size > 0 && others.size <= SMALL_GROUP;
}

/** `followUpSuggestions` over the fixture's threads; `decorate` adds the rows' `to`. */
export function v4FollowUpSuggestions(d: {
  threads: Map<string, ThreadState>;
  now: () => number;
  own: ReadonlyMap<string, string>;
  decorate: (row: MailThreadRow) => MailThreadRow;
}) {
  return async (): Promise<MailThreadRow[]> => {
    const nowMs = d.now();
    return [...d.threads.values()]
      .filter((t) => suggested(t, d.own.get(t.row.accountId)?.toLowerCase(), nowMs))
      .map((t) => d.decorate({ ...t.row, senders: [...t.row.senders] }))
      .sort((a, b) => b.lastDateMs - a.lastDateMs);
  };
}

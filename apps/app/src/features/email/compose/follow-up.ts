// "Remind me if no reply in…" (AC23, H): the compose footer's choice becomes a
// follow-up due time recorded on send through the existing follow-up op.

export const FOLLOW_UP_CHOICES = [
  { id: "1d", label: "1 day", days: 1 },
  { id: "3d", label: "3 days", days: 3 },
  { id: "1w", label: "1 week", days: 7 },
  { id: "2w", label: "2 weeks", days: 14 },
] as const;

export type FollowUpChoice = (typeof FOLLOW_UP_CHOICES)[number]["id"];

/** Due at 9:00 local on the day `days` from now. */
export function followUpDueMs(choice: FollowUpChoice, nowMs: number): number {
  const days = FOLLOW_UP_CHOICES.find((c) => c.id === choice)?.days ?? 3;
  const d = new Date(nowMs);
  d.setDate(d.getDate() + days);
  d.setHours(9, 0, 0, 0);
  return d.getTime();
}

/** A reminder a send set (call 157): `undo` puts back the conversation's reminder from
 *  before (or none), `redo` sets the send's again. */
export type SentReminder = { undo: () => Promise<void>; redo: () => Promise<void> };

// By the email's draft id, which it keeps while queued, scheduled or failed: taking the
// send back (its Undo, the Outbox's Edit or Delete) undoes the reminder that came with
// it, so nothing waits on a reply to an email that never went. Kept for this run of the
// app only (the draft doesn't store the reminder).
const sentReminders = new Map<string, SentReminder>();

export function rememberSentReminder(draftId: string, reminder: SentReminder): void {
  sentReminders.set(draftId, reminder);
}

/** The reminder the send set, once: taking it forgets it. */
export function takeSentReminder(draftId: string | null | undefined): SentReminder | null {
  if (!draftId) return null;
  const r = sentReminders.get(draftId) ?? null;
  sentReminders.delete(draftId);
  return r;
}

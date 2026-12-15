// HW-20 — Waiting on's mail, shaped from the mail engine's Follow-ups rows.
// Moved out of dashboard-data-context.tsx (HW-22) to keep that file under the
// 32 KB ratchet; the context re-exports it.

import type { WaitingMail } from "@/features/tasks/home-waiting";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

/** The engine's Follow-ups rows as Waiting on's mail: whom you wrote to, and when. */
export function waitingMailOf(
  rows: readonly MailThreadRow[],
  /** Your own addresses (lowercase): never the one you're waiting on. */
  mine: ReadonlySet<string> = new Set(),
): WaitingMail[] {
  const out: WaitingMail[] = [];
  const notMine = (a: { email: string }) => !mine.has(a.email.trim().toLowerCase());
  for (const r of rows) {
    if (r.followUpAtMs == null) continue;
    // The desktop engine's rows carry no recipients yet: then the other side's last sender.
    const to = r.to?.find(notMine) ?? r.senders.find(notMine) ?? null;
    out.push({
      threadId: r.threadId,
      subject: r.subject.trim() || "(No subject)",
      who: to?.name?.trim() || to?.email || "No reply yet",
      whoEmail: to?.email ?? null,
      sinceMs: r.lastDateMs,
      dueMs: r.followUpAtMs,
    });
  }
  return out;
}

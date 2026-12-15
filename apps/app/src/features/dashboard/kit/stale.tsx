// HW-2 — "Updated <time>" (AC13, P4): shown only when a source failed and the
// widget is showing its last good value. Never a digest line on fresh data.

import { dayOffset, formatPastDay, formatTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";

import { KIT_COPY } from "./copy";
import { Keep } from "./tile";

/** "Updated 10:31" today, "Updated yesterday", "Updated Fri", "Updated Dec 2". */
export function updatedLabel(at: number, now: Date = new Date()): string {
  const offset = dayOffset(at, now);
  const when = offset === 0 ? formatTime(at) : offset === -1 ? "yesterday" : formatPastDay(at, now);
  return `${KIT_COPY.updated} ${when}`;
}

/** The quiet stale line. Its time is never cut. */
export function Stale({ at, now, className }: { at: number; now?: Date; className?: string }) {
  return (
    <p className={cn("min-w-0 text-xs text-subtle-foreground", className)}>
      <Keep>{updatedLabel(at, now)}</Keep>
    </p>
  );
}

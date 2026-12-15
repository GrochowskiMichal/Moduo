// HW-2 — "Updated <time>" (AC13, P4): shown only when a source failed and the
// widget is showing its last good value. Never a digest line on fresh data.

import { dayOffset, formatPastDay, formatTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";

import { KIT_COPY } from "./copy";
import { Keep } from "./tile";
import { useTileLayout } from "./tile-box";

/** Under this width inside, the line shows the time alone ("Updated" stays for assistive tech). */
const STALE_FULL_MIN = 120;

/** "10:31" today, "yesterday", "Fri", "Dec 2". */
export function updatedWhen(at: number, now: Date = new Date()): string {
  const offset = dayOffset(at, now);
  return offset === 0 ? formatTime(at) : offset === -1 ? "yesterday" : formatPastDay(at, now);
}

/** "Updated 10:31" today, "Updated yesterday", "Updated Fri", "Updated Dec 2". */
export function updatedLabel(at: number, now: Date = new Date()): string {
  return `${KIT_COPY.updated} ${updatedWhen(at, now)}`;
}

/** The quiet stale line. Its time is never cut; a narrow tile shows the time alone. */
export function Stale({ at, now, className }: { at: number; now?: Date; className?: string }) {
  const width = useTileLayout().inner.width;
  const short = width > 0 && width < STALE_FULL_MIN;
  return (
    <p data-stale="" className={cn("min-w-0 text-xs text-subtle-foreground", className)}>
      {short ? (
        <>
          <span className="sr-only">{`${KIT_COPY.updated} `}</span>
          <Keep>{updatedWhen(at, now)}</Keep>
        </>
      ) : (
        <Keep>{updatedLabel(at, now)}</Keep>
      )}
    </p>
  );
}

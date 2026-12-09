// Calendar's first-visit highlight as a still (AO-10, frame M1): a working week
// with a task being dragged onto Thursday. Drawn with tokens, not recorded; the
// real clip comes with Calendar's rebuild. Decorative: the words carry it.

import { cn } from "../../lib/utils";

const DAYS = ["Mon 7", "Tue 8", "Wed 9", "Thu 10", "Fri 11"] as const;

function StillEvent({ className, children }: { className?: string; children?: string }) {
  return (
    <span
      className={cn(
        "absolute inset-x-1.5 rounded-md bg-muted px-2 py-1.5 text-xs leading-tight text-muted-foreground",
        className,
      )}
    >
      {children ? <span className="line-clamp-2">{children}</span> : null}
    </span>
  );
}

export function CalendarStill() {
  return (
    <div
      aria-hidden
      data-slot="first-visit-still"
      className="absolute inset-0 grid grid-cols-5 bg-background"
    >
      {DAYS.map((day) => (
        <div
          key={day}
          className="relative border-l border-border px-2 py-2.5 text-xs text-muted-foreground first:border-l-0"
        >
          {day}
          {day === "Mon 7" ? <StillEvent className="top-16 h-9">Acme call</StillEvent> : null}
          {day === "Wed 9" ? <StillEvent className="top-28 h-10">Review</StillEvent> : null}
          {day === "Thu 10" ? (
            <>
              <StillEvent className="top-16 h-11 border border-dashed border-muted-foreground bg-transparent" />
              <StillEvent className="top-13 -left-8 right-1 -rotate-3 bg-state-active text-foreground shadow-(--shadow-overlay)">
                Send the moodboard to Acme
              </StillEvent>
            </>
          ) : null}
        </div>
      ))}
    </div>
  );
}

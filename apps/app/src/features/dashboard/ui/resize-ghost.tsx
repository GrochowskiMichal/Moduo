// HW-5 — the outline of where a tile is going, with its size in the corner
// (the studio's g5resizeGhost: "resize", "noroom"). The corner resize draws it
// over the cells the new size covers; the gallery's drag over the cells a new
// widget would take. With no room it turns to the warning colour and says so.

import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

export function ResizeGhost({
  fits,
  label,
  style,
  className,
}: {
  fits: boolean;
  label: string;
  /** Placement only: grid lines, or px over the page. */
  style?: CSSProperties;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      data-resize-ghost={fits ? "" : "no-room"}
      style={style}
      className={cn(
        "pointer-events-none relative rounded-lg ring-2 ring-inset",
        fits ? "bg-foreground/5 ring-foreground" : "bg-warning/10 ring-warning",
        className,
      )}
    >
      <span
        data-resize-label=""
        className={cn(
          "absolute right-2 bottom-2 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
          fits ? "bg-foreground font-mono text-background" : "bg-warning text-warning-foreground",
        )}
      >
        {label}
      </span>
    </div>
  );
}

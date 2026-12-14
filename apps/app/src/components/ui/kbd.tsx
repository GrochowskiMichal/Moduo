import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A keyboard-key badge. The single source for rendering a shortcut key across
 * the app (the tasks capture hint, the email + global shortcut sheets). Kept in
 * the primitive layer so app chrome doesn't reach into a feature for it.
 *
 * `tone="inherit"` is for a key inside a button: no fill, and a hairline in the
 * button's own text colour, so the chip looks the same on a filled button
 * (Send, Done) as on a ghost one beside it.
 */
export function Kbd({
  children,
  className,
  tone = "muted",
}: {
  children: ReactNode;
  className?: string;
  tone?: "muted" | "inherit";
}) {
  return (
    <kbd
      data-tone={tone}
      className={cn(
        "rounded border px-1 py-0.5 font-mono text-2xs",
        tone === "inherit"
          ? "border-current/25 bg-transparent text-current opacity-80"
          : "border-border bg-muted text-muted-foreground",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

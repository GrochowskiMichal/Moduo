import { cn } from "@/lib/utils";

import { stepLabel } from "./copy";

/**
 * Onboarding's step bar (call 36a): one segment per step, the done and current
 * ones filled. It leads the card in place of the mark (`AuthCardHeader lead`).
 */
export function StepBar({
  step,
  count,
  className,
}: {
  /** 1-based. */
  step: number;
  count: number;
  className?: string;
}) {
  return (
    <div data-slot="step-bar" className={cn("flex gap-1", className)}>
      <span className="sr-only">{stepLabel(step, count)}</span>
      {Array.from({ length: count }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional and never reorder
          key={i}
          aria-hidden
          data-on={i < step || undefined}
          className="h-(--step-bar-h) flex-1 rounded-full bg-border data-on:bg-foreground"
        />
      ))}
    </div>
  );
}

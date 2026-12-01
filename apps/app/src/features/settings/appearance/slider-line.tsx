import { useEffect, useRef } from "react";

import { Slider } from "../../../components/ui/slider";

/** Key steps commit one by one; a held arrow coalesces into one push after this pause. */
export const COMMIT_PAUSE_MS = 300;

type Props = {
  /** The visible label beside the track ("Hue", "Amount"). */
  label: string;
  /** The thumb's accessible name, unique on the page ("Tint hue", "Accent hue"). */
  thumbLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  track?: "default" | "hue";
  /** Shown at the end of the line (Amount's percentage); Hue shows none. */
  output?: string;
  /** What a screen reader announces for a value, when the raw number isn't it. */
  valueText?: (value: number) => string;
  /** Every drag tick: applies live, no push. */
  onPreview: (value: number) => void;
  /** Stores and pushes: once per drag, once per pause in key steps. */
  onCommit: (value: number) => void;
};

/**
 * One labelled Custom slider (round-2 prototype: "Hue" and "Amount" beside
 * their tracks). A previewed value is never left unpushed: release pushes it
 * at once, key steps push after a pause, and losing the pointer or unmounting mid-drag
 * commits what was last shown.
 */
export function SliderLine({
  label,
  thumbLabel,
  value,
  min,
  max,
  step,
  track,
  output,
  valueText,
  onPreview,
  onCommit,
}: Props) {
  // The value shown but not yet pushed, and the pause timer.
  const pending = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A pointer drag pushes at once on release; only key steps wait for the pause.
  const dragging = useRef(false);
  const commitRef = useRef(onCommit);
  useEffect(() => {
    commitRef.current = onCommit;
  });

  useEffect(() => {
    const pendingBox = pending;
    const timerBox = timer;
    const commit = commitRef;
    return () => {
      if (timerBox.current) clearTimeout(timerBox.current);
      if (pendingBox.current !== null) commit.current(pendingBox.current);
    };
  }, []);

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current === null) return;
    const next = pending.current;
    pending.current = null;
    commitRef.current(next);
  };

  const flushSoon = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, COMMIT_PAUSE_MS);
  };

  return (
    <div className="flex items-center gap-3">
      <span className="w-14 shrink-0 text-xs text-muted-foreground" aria-hidden>
        {label}
      </span>
      <Slider
        thumbLabel={thumbLabel}
        thumbValueText={valueText?.(value)}
        track={track}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => {
          if (next === undefined) return;
          pending.current = next;
          onPreview(next);
        }}
        onValueCommit={([next]) => {
          if (next === undefined) return;
          pending.current = next;
          if (dragging.current) {
            dragging.current = false;
            flush();
          } else flushSoon();
        }}
        onPointerDown={() => {
          dragging.current = true;
        }}
        onKeyDown={() => {
          dragging.current = false;
        }}
        // Radix ends a slide only on pointerup; a lost capture would strand the value.
        onLostPointerCapture={flushSoon}
      />
      <output className="w-10 shrink-0 text-right text-xs text-foreground tabular-nums">
        {output}
      </output>
    </div>
  );
}

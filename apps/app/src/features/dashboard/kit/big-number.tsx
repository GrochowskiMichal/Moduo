// HW-2 — big numbers (spec assumption 6, H63 a): the only text that scales
// with the window, snapped to five token steps. The size is picked by
// measuring the real text in the DOM with tabular digits (canvas ran 1–3 px
// short in the studio), at each step, largest first, in the element's own
// font, and measured again once the fonts load or the face changes.

import { type RefObject, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { DISPLAY_CLASS, DISPLAY_STEPS, type DisplayStep, pickDisplayStep } from "./fit";
import { Keep } from "./tile";

/** Classes every big number and its measure share. */
const BIG = "whitespace-nowrap tabular-nums leading-none";
const STEP_CLASSES: readonly string[] = Object.values(DISPLAY_CLASS);

/**
 * The largest step at which `text` fits `maxWidth` × `maxHeight`, measured on
 * the hidden span `probe` points at (styled like the number). Null when even
 * 32 doesn't fit (draw another layout); undefined before the first measure.
 * `fontKey`: the probe's font classes, so a new face or weight measures again.
 */
export function useFitBig(
  probe: RefObject<HTMLElement | null>,
  text: string,
  maxWidth: number,
  maxHeight: number,
  fontKey = "",
): DisplayStep | null | undefined {
  const [step, setStep] = useState<DisplayStep | null | undefined>(undefined);
  const [fontsStamp, setFontsStamp] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: text, fontKey and fontsStamp change what the probe measures
  useLayoutEffect(() => {
    const el = probe.current;
    if (!el) return;
    const base = el.className
      .split(" ")
      .filter((c) => !STEP_CLASSES.includes(c))
      .join(" ");
    const widths = new Map<DisplayStep, number>();
    for (const s of DISPLAY_STEPS) {
      el.className = `${base} ${DISPLAY_CLASS[s]}`;
      // The studio's 2 px of slack for the last digit's side bearing.
      widths.set(s, el.getBoundingClientRect().width + 2);
    }
    el.className = base;
    const next = pickDisplayStep(
      (s) => widths.get(s) ?? Number.POSITIVE_INFINITY,
      maxWidth,
      maxHeight,
    );
    setStep((prev) => (prev === next ? prev : next));
  }, [probe, text, maxWidth, maxHeight, fontKey, fontsStamp]);

  // A face font that arrives later changes the widths: measure again.
  useLayoutEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts?.addEventListener) return;
    const onDone = () => setFontsStamp((n) => n + 1);
    fonts.addEventListener("loadingdone", onDone);
    return () => fonts.removeEventListener("loadingdone", onDone);
  }, []);

  return step;
}

export interface BigNumberProps {
  /** The number or time, as shown ("18:42", "7"). */
  value: string;
  /** The room it may take, px. */
  maxWidth: number;
  maxHeight: number;
  /** The face's font and weight (HW-40); the app font by default. */
  className?: string;
}

/**
 * A big number at the largest of the five steps that fits. Never cut: when
 * even 32 doesn't fit it draws nothing, so give it a layout with room (check
 * with `useFitBig` first when the tile may be that small).
 */
export function BigNumber({ value, maxWidth, maxHeight, className }: BigNumberProps) {
  const probe = useRef<HTMLSpanElement>(null);
  const step = useFitBig(probe, value, maxWidth, maxHeight, className);
  return (
    <span className="relative inline-block">
      <span
        ref={probe}
        aria-hidden="true"
        className={cn(BIG, "pointer-events-none invisible absolute top-0 left-0", className)}
      >
        {value}
      </span>
      {step ? (
        // The step class joins after cn: tailwind-merge reads text-display-* as a
        // colour and would drop it for a face's text-foreground.
        <span data-display-step={step} className={`${cn(BIG, className)} ${DISPLAY_CLASS[step]}`}>
          {/* Block: an inline box at leading-none overhangs its line by the font's descent. */}
          <Keep className="block">{value}</Keep>
        </span>
      ) : null}
    </span>
  );
}

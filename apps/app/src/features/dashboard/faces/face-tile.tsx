// HW-40 — the pieces a face draws with (see faces.ts for the whole API): the
// tile without a title row (H75 a), the room inside it, big digits and row
// numbers in the face's font, and the measure that fits them. Faces draw
// through these and the kit; nothing here sets a font, weight or size inline.

import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { DISPLAY_CLASS, DISPLAY_STEPS, type DisplayStep, tilePadding } from "../kit/fit";
import { Keep } from "../kit/tile";
import { useTileBox } from "../kit/tile-box";
import type { Room, StepWidth } from "./clock";
import { useFaceFont } from "./face-fonts";
import { type FaceFontKey, faceTextProps, type FaceWeight } from "./faces";

/** The room inside a face's tile, px: its padding, and never a title row. */
export function useFaceRoom(): Room {
  const box = useTileBox();
  const pad = tilePadding(box);
  return { width: Math.max(0, box.width - pad * 2), height: Math.max(0, box.height - pad * 2) };
}

export interface FaceTileProps {
  children: ReactNode;
  /** Monochrome (the native dimmed and tinted widgets): the sky's hues drop to greys (H32 b). */
  mono?: boolean;
  className?: string;
}

/** A face's tile: the kit's padding, no title row whatever the Title row setting says. */
export function FaceTile({ children, mono, className }: FaceTileProps) {
  const box = useTileBox();
  return (
    <div
      data-tile=""
      data-face-mono={mono ? "" : undefined}
      className={cn(
        "relative flex h-full w-full min-w-0 flex-col overflow-hidden",
        tilePadding(box) === 12 ? "p-3" : "p-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface FaceFontProps {
  font: FaceFontKey;
  weight: FaceWeight;
}

/**
 * A big number in the face's font at one of the five display steps. Its glyph
 * box is exactly 1 em tall, so a face whose content box overflows its line
 * (Bodoni Moda) still measures and stacks true.
 */
export function FaceDigits({
  text,
  step,
  font,
  weight,
  className,
}: FaceFontProps & { text: string; step: DisplayStep; className?: string }) {
  return (
    <span
      {...faceTextProps(font, weight)}
      data-display-step={step}
      // The step class joins after cn: tailwind-merge reads text-display-* as a colour.
      className={`${cn("block whitespace-nowrap leading-none text-foreground", className)} ${DISPLAY_CLASS[step]}`}
    >
      <Keep className="block h-[1em]">{text}</Keep>
    </span>
  );
}

/** Row sizes a face's smaller numbers take (studio `fnum`): 20 and 24 px. */
export type FaceNumberSize = "xl" | "2xl";
const NUMBER_SIZE: Record<FaceNumberSize, string> = { xl: "text-xl", "2xl": "text-2xl" };

/** A row-sized number in the face's font (H45: faces keep their font in rows too). */
export function FaceNumber({
  text,
  size,
  font,
  weight,
  className,
}: FaceFontProps & { text: string; size: FaceNumberSize | DisplayStep; className?: string }) {
  const sizeClass = typeof size === "number" ? DISPLAY_CLASS[size] : NUMBER_SIZE[size];
  return (
    <span
      {...faceTextProps(font, weight)}
      className={`${cn("block whitespace-nowrap leading-tight text-foreground", className)} ${sizeClass}`}
    >
      <Keep className="block">{text}</Keep>
    </span>
  );
}

export interface FaceWidths {
  /** A hidden probe to render inside the face's tile (it measures in place). */
  probe: ReactNode;
  /** A text's width at a step, px; null until measured. */
  width: StepWidth | null;
  /** A caption's width (12 px, the app font), px; null until measured. */
  caption: ((text: string) => number) | null;
}

const key = (step: DisplayStep | "cap", text: string) => `${step}\u0000${text}`;

/**
 * Measures `texts` at the five display steps in the face's font, and
 * `captions` at the caption size, in the DOM (tabular digits, the studio's
 * 2 px of slack), again when the face's font arrives or the font changes.
 */
export function useFaceWidths(
  font: FaceFontKey,
  weight: FaceWeight,
  texts: readonly string[],
  captions: readonly string[] = [],
): FaceWidths {
  const fontStamp = useFaceFont(font);
  const [fontsStamp, setFontsStamp] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<ReadonlyMap<string, number> | null>(null);
  const textsKey = texts.join("\u0001");
  const captionsKey = captions.join("\u0001");

  // biome-ignore lint/correctness/useExhaustiveDependencies: the stamps and keys change what the probe holds
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Layout px, not screen px: a face drawn scaled (the picker's thumbnails at
    // three quarters) would otherwise measure its text too narrow and pick a step too big.
    // offsetHeight rounds, so an unscaled probe reads a hair off 1: treat that as 1.
    const ratio = el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1;
    const scale = Math.abs(ratio - 1) < 0.02 ? 1 : ratio;
    const next = new Map<string, number>();
    for (const span of Array.from(el.children) as HTMLElement[]) {
      const k = span.dataset.measure;
      if (k !== undefined) next.set(k, span.getBoundingClientRect().width / (scale || 1) + 2);
    }
    setWidths((prev) => {
      if (prev && prev.size === next.size) {
        let same = true;
        for (const [k, v] of next) if (prev.get(k) !== v) same = false;
        if (same) return prev;
      }
      return next;
    });
  }, [textsKey, captionsKey, font, weight, fontStamp, fontsStamp]);

  // Any font that finishes loading can change a width: measure again.
  useLayoutEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts?.addEventListener) return;
    const onDone = () => setFontsStamp((n) => n + 1);
    fonts.addEventListener("loadingdone", onDone);
    return () => fonts.removeEventListener("loadingdone", onDone);
  }, []);

  const probe = (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none invisible absolute top-0 left-0 flex flex-col items-start"
    >
      {texts.flatMap((text) =>
        DISPLAY_STEPS.map((step) => (
          <span
            key={key(step, text)}
            data-measure={key(step, text)}
            {...faceTextProps(font, weight)}
            className={`whitespace-nowrap leading-none ${DISPLAY_CLASS[step]}`}
          >
            {text}
          </span>
        )),
      )}
      {captions.map((text) => (
        <span
          key={key("cap", text)}
          data-measure={key("cap", text)}
          className="whitespace-nowrap text-xs tabular-nums"
        >
          {text}
        </span>
      ))}
    </div>
  );

  const measured = useMemo(() => {
    if (!widths) return { width: null, caption: null };
    return {
      width: ((text, step) => widths.get(key(step, text)) ?? Number.POSITIVE_INFINITY) as StepWidth,
      caption: (text: string) => widths.get(key("cap", text)) ?? Number.POSITIVE_INFINITY,
    };
  }, [widths]);

  return { probe, ...measured };
}

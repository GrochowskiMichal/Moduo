// HW-2 — the line illustrations for Home's states (H52 a): hairline drawings
// in the app's greys, with one lighter detail. Strokes ride `currentColor` on
// the text tokens, so every theme (Dark, Black, Light, monochrome) carries
// them; nothing here has a colour of its own. A widget can draw its own
// (the studio's "All done", "Nothing next" …) through `LineIllustration`.

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The drawing's main lines (the studio's --il). */
export const ILL_LINE = "text-subtle-foreground";
/** Its one detail (the studio's --il2). */
export const ILL_DETAIL = "text-muted-foreground";

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const detail = { ...line, strokeWidth: 1.5 } as const;

/** The three generic drawings, 96 × 72 (the studio's frame). */
export const ILLUSTRATIONS = {
  /** An empty tray with a check: nothing here, and that's fine. */
  empty: (
    <>
      <g className={ILL_LINE} {...line}>
        <path d="M14 44 24 24h48l10 20" />
        <path d="M14 44v14a4 4 0 0 0 4 4h60a4 4 0 0 0 4-4V44H63l-4 6H37l-4-6Z" />
        <path d="M27 10v6M24 13h6M70 8v4M68 10h4" />
      </g>
      <path className={ILL_DETAIL} {...detail} d="m40 33 5.5 5.5L57 27" />
    </>
  ),
  /** A panel with a mark: it couldn't load. */
  error: (
    <>
      <g className={ILL_LINE} {...line}>
        <rect x="14" y="12" width="56" height="44" rx="4" />
        <path d="M14 24h56M24 34h28M24 42h20" />
      </g>
      <circle
        className={cn(ILL_DETAIL, "fill-card")}
        cx="72"
        cy="54"
        r="11"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path className={ILL_DETAIL} {...detail} d="M72 48.5v6M72 59v.5" />
    </>
  ),
  /** A panel waiting for its source: connect it. */
  notConnected: (
    <>
      <g className={ILL_LINE} {...line}>
        <rect x="14" y="16" width="56" height="38" rx="4" />
        <path d="M14 27h56M24 37h12M42 37h12M24 45h12" />
      </g>
      <circle
        className={cn(ILL_DETAIL, "fill-card")}
        cx="72"
        cy="54"
        r="11"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path className={ILL_DETAIL} {...detail} d="M72 49v10M67 54h10" />
    </>
  ),
} as const;

export type IllustrationKey = keyof typeof ILLUSTRATIONS;

/** The drawing's width on a tile, from the tile's size (the studio's `zq`). */
export function illustrationWidth(tile: { width: number; height: number }): 44 | 48 | 64 | 88 {
  if (tile.width < 200) return 44;
  if (tile.height >= 260) return 88;
  if (tile.height >= 150) return 64;
  return 48;
}

const WIDTH_CLASS: Record<44 | 48 | 64 | 88, string> = {
  44: "w-11",
  48: "w-12",
  64: "w-16",
  88: "w-22",
};

/**
 * A line drawing in the kit's frame: 96 × 72, greys only, hidden from
 * assistive tech (the state's words say it). Pass a key or your own paths.
 */
export function LineIllustration({
  drawing,
  width,
  className,
}: {
  drawing: IllustrationKey | ReactNode;
  width: 44 | 48 | 64 | 88;
  className?: string;
}) {
  const body =
    typeof drawing === "string" && drawing in ILLUSTRATIONS
      ? ILLUSTRATIONS[drawing as IllustrationKey]
      : drawing;
  return (
    <svg
      viewBox="0 0 96 72"
      aria-hidden="true"
      focusable="false"
      className={cn("block h-auto shrink-0", WIDTH_CLASS[width], className)}
    >
      {body}
    </svg>
  );
}

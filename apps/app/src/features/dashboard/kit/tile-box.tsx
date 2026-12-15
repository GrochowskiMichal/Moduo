// HW-2 — a tile's size in pixels, for its body to pick a layout from
// (`useTileBox`). The provider measures the element it draws, or takes a fixed
// box (stories, the fit check, the expanded view's live tile at true size).
// It also carries the density, so a story can draw all three side by side.

import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";

import { useDensity } from "../hooks/use-density";
import type { WidgetDensity } from "../widget-density";
import { layoutFor, rowHeights, type TileBox, type TileLayout } from "./fit";

interface TileContextValue {
  box: TileBox;
  density: WidgetDensity | null;
  titleHidden: boolean;
}

const TileContext = createContext<TileContextValue>({
  box: { width: 0, height: 0 },
  density: null,
  titleHidden: false,
});

export interface TileBoxProviderProps {
  children: ReactNode;
  /** A fixed size: no measuring, and the element is drawn at exactly this size. */
  box?: TileBox;
  /** Draw at this density instead of the app's (stories). */
  density?: WidgetDensity;
  /** The widget's "Title row" setting is off (HW-3). */
  titleHidden?: boolean;
  className?: string;
}

/** Measures (or fixes) the tile's box and gives it to `useTileBox` below. */
export function TileBoxProvider({
  children,
  box,
  density,
  titleHidden = false,
  className,
}: TileBoxProviderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<TileBox>({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (box) return;
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      // Floor: a fractional grid cell must not lend the fit half a pixel it hasn't got.
      const next = { width: Math.floor(r.width), height: Math.floor(r.height) };
      setMeasured((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      );
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [box]);

  const width = box?.width ?? measured.width;
  const height = box?.height ?? measured.height;
  const value = useMemo(
    () => ({ box: { width, height }, density: density ?? null, titleHidden }),
    [width, height, density, titleHidden],
  );

  return (
    <div
      ref={ref}
      data-density={density}
      className={cn("relative", !box && "h-full w-full", className)}
      // A fixed box is geometry: the tile is drawn at exactly that size.
      style={box ? { width: box.width, height: box.height } : undefined}
    >
      <TileContext.Provider value={value}>{children}</TileContext.Provider>
    </div>
  );
}

/** The tile's size in pixels (0 × 0 before it is measured). */
export function useTileBox(): TileBox {
  return useContext(TileContext).box;
}

/** The density the tile draws at: the provider's, else the app's. */
export function useTileDensity(): WidgetDensity {
  const own = useContext(TileContext).density;
  const app = useDensity();
  return own ?? app;
}

/** The tile's layout from its box (`layoutFor`) and the title-row setting. */
export function useTileLayout(): TileLayout {
  const { box, titleHidden } = useContext(TileContext);
  return useMemo(() => layoutFor(box, { titleHidden }), [box, titleHidden]);
}

/**
 * The name the person gave the widget (HW-7), or null. Its own context, not
 * the box's: an expanded view nests a fresh `TileBoxProvider`, and the name
 * must reach through it. The frame and the expanded view provide it.
 */
const TileNameContext = createContext<string | null>(null);

export function TileNameProvider({ name, children }: { name: string | null; children: ReactNode }) {
  return <TileNameContext.Provider value={name}>{children}</TileNameContext.Provider>;
}

/** The widget's name as shown: the person's name for it, else the body's own (`fallback`). */
export function useTileName(fallback: string): string {
  return useContext(TileNameContext) ?? fallback;
}

/** The fixed row heights for the tile's density. */
export function useRowHeights(): { one: number; two: number } {
  return rowHeights(useTileDensity());
}

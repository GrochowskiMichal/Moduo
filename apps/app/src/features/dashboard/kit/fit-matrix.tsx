// HW-2 — a widget drawn at true size in every window, density and title-row
// setting, for its "Home fit/<Widget>" stories. Each tile carries
// `data-fit-tile` with its label, which the fit check (`fitCheck`, through
// e2e/tests/visual/home-fit.spec.ts) runs over.

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { WidgetSize } from "../engine/types";
import type { WidgetDensity } from "../widget-density";
import { TileBoxProvider } from "./tile-box";
import { TILE_BOXES, tileBoxFor, type WindowCells, windowLabel } from "./tile-boxes";

const DENSITIES: readonly WidgetDensity[] = ["comfortable", "compact", "dense"];

export interface FitMatrixProps {
  /** The sizes to draw (a story per size passes one). */
  sizes: readonly WidgetSize[];
  /** The widget body at one size. */
  children: (size: WidgetSize) => ReactNode;
  windows?: readonly WindowCells[];
  densities?: readonly WidgetDensity[];
  /** Title row settings to draw: on (false = not hidden) and off. */
  titleHidden?: readonly boolean[];
  /** Goes before each tile's label, when a story draws one widget several ways. */
  name?: string;
}

/** One tile, drawn in the frame's card at exactly its box. */
export function FitTile({
  label,
  box,
  density,
  titleHidden,
  children,
}: {
  label: string;
  box: { width: number; height: number };
  density?: WidgetDensity;
  titleHidden?: boolean;
  children: ReactNode;
}) {
  return (
    <figure className="flex flex-col gap-1.5">
      <TileBoxProvider
        box={box}
        density={density}
        titleHidden={titleHidden}
        className="overflow-hidden rounded-xl bg-card text-foreground"
      >
        <div data-fit-tile={label} className="h-full w-full">
          {children}
        </div>
      </TileBoxProvider>
      <figcaption className="text-xs text-subtle-foreground">{label}</figcaption>
    </figure>
  );
}

export function FitMatrix({
  sizes,
  children,
  windows = TILE_BOXES,
  densities = DENSITIES,
  titleHidden = [false, true],
  name,
}: FitMatrixProps) {
  return (
    <div className="flex flex-col gap-8 bg-background p-6">
      {densities.map((density) => (
        <section key={density} data-density={density} className="flex flex-col gap-6">
          {titleHidden.map((hidden) => (
            <div key={String(hidden)} className="flex flex-wrap items-start gap-6">
              {sizes.flatMap((size) =>
                windows.map((win) => {
                  const label = `${name ? `${name}, ` : ""}${size} in ${windowLabel(win)}, ${density}, title row ${hidden ? "off" : "on"}`;
                  return (
                    <FitTile
                      key={label}
                      label={label}
                      box={tileBoxFor(win, size)}
                      density={density}
                      titleHidden={hidden}
                    >
                      {children(size)}
                    </FitTile>
                  );
                }),
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

/** A story's page, in the app's look (stories render on the app's tokens). */
export function FitPage({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("min-h-screen bg-background font-sans", className)}>{children}</div>;
}

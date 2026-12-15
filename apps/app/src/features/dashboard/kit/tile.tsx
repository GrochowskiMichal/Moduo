// HW-2 — the pieces every widget body is built from, so none hand-builds a
// row, a "more" line or a title row (§Fitting): rows keep their height and
// stack from the top; "N more" and a widget's buttons are pinned to the
// bottom edge; never "1 more".

import type { MouseEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

import { moreLabel } from "./fit";
import { ROW_FOCUS_RING } from "./focus-ring";
import { useTileActions } from "./tile-actions";
import { useTileLayout, useTileName } from "./tile-box";

/**
 * Text that must never be cut: numbers, times and button labels. The fit
 * check (`fitCheck`) fails a tile where one is clipped or ellipsised.
 */
export function Keep({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span data-keep="" className={cn("shrink-0 whitespace-nowrap", className)}>
      {children}
    </span>
  );
}

export interface TileProps {
  /** The widget's name, for its title row. */
  name: string;
  /** A small icon before the name. */
  icon?: ReactNode;
  /** Things on the title row's right (a count, a pill). */
  right?: ReactNode;
  /** The title's click; by default it opens the widget's module (HW-3). */
  onTitleClick?: () => void;
  children: ReactNode;
  /** Classes for the body (a widget's own direction or gap). */
  bodyClassName?: string;
}

/**
 * The inside of a tile: padding, the title row while there's room (160 px
 * tall, and the widget's setting), and the body. The card around it (radius,
 * surface) is the frame's. Must sit inside a `TileBoxProvider`.
 */
export function Tile({ name: own, icon, right, onTitleClick, children, bodyClassName }: TileProps) {
  const layout = useTileLayout();
  // A widget the person renamed shows their name (HW-7).
  const name = useTileName(own);
  const { openModule } = useTileActions();
  const titleClick = onTitleClick ?? openModule ?? undefined;
  return (
    <div
      data-tile=""
      className={cn(
        "flex h-full w-full flex-col overflow-hidden",
        layout.pad === 12 ? "p-3" : "p-4",
      )}
    >
      {layout.title ? (
        <div
          data-tile-title=""
          className="flex h-7.5 shrink-0 items-start justify-between gap-2 text-sm font-semibold text-foreground"
        >
          {titleClick ? (
            <button
              type="button"
              onClick={titleClick}
              className={cn(
                "inline-flex min-w-0 items-center gap-1.5 rounded-sm hover:underline",
                ROW_FOCUS_RING,
              )}
            >
              {icon}
              <span className="truncate">{name}</span>
            </button>
          ) : (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {icon}
              <span className="truncate">{name}</span>
            </span>
          )}
          {right ? <span className="flex shrink-0 items-center gap-2">{right}</span> : null}
        </div>
      ) : null}
      <div
        className={cn("flex min-h-0 flex-1", layout.split ? "gap-10" : "flex-col", bodyClassName)}
      >
        {children}
      </div>
    </div>
  );
}

/** A column of rows that stack from the top, with the "more" line pinned to the bottom. */
export function TileList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", className)}>{children}</div>;
}

interface TileRowBase {
  /** The row's fixed height from `fitRows` (spare room never stretches it). */
  height: number;
  children: ReactNode;
  className?: string;
}

export type TileRowProps = TileRowBase &
  (
    | { onClick?: undefined; label?: undefined }
    | {
        /**
         * Every row is a link (P3): a click anywhere on it opens it. On Home
         * that's `useRowClick()`: expand on this row, ⌘-click opens the item.
         */
        onClick: (e: MouseEvent) => void;
        /** What the row opens, for assistive tech (the task's title). */
        label: string;
      }
  );

/**
 * One row. 28 px or taller (hit target, P3), the focus ring on keys, the
 * hover step from the state layer. Its content is the widget's own. With
 * `onClick` the whole row opens it (a button stretched under the content);
 * one-step controls inside it (check, Join, Got it) go in `TileRowControl`,
 * which sits above that button, so no button is ever inside another.
 */
export function TileRow({ height, children, onClick, label, className }: TileRowProps) {
  return (
    <div
      data-row=""
      className={cn(
        "-mx-2 flex shrink-0 items-center gap-3 overflow-hidden rounded-md px-2 text-left",
        onClick && "relative hover:bg-state-hover",
        className,
      )}
      // The row's height is geometry from the fit, not a design value.
      style={{ height }}
    >
      {onClick ? (
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className={cn("absolute inset-0 rounded-md", ROW_FOCUS_RING, "focus-visible:ring-inset")}
        />
      ) : null}
      {children}
    </div>
  );
}

/**
 * A control inside a row (a check, Join, Got it): clickable above the row's
 * own link. Space on the focused row presses it (HW-4).
 */
export function TileRowControl({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span data-row-control="" className={cn("relative z-10 flex shrink-0 items-center", className)}>
      {children}
    </span>
  );
}

export interface MoreLineProps {
  /** How many items didn't fit. 0 or 1 draws no count (never "1 more"). */
  count: number;
  /** The widget's name, when its title row is hidden ("Focus, 7 more"). */
  name?: string;
  /** Its click; by default it opens the expanded view (HW-3). */
  onClick?: () => void;
  /** What the count counts, when the studio names it ("7 more sounds", HW-44). */
  noun?: string;
  /** The widget's buttons, on the right of the same line. */
  children?: ReactNode;
}

/** The bottom line: "N more" and the widget's buttons, pinned to the tile's bottom edge. */
export function MoreLine({ count, name: own, onClick, noun, children }: MoreLineProps) {
  const { expand, expanded } = useTileActions();
  // The person's name for the widget (HW-7), where the body names it at all.
  const shown = useTileName(own ?? "");
  const name = own === undefined ? undefined : shown;
  const label = moreLabel(count, name, noun);
  if (!label && !children) return null;
  // In the box the whole list is already there: "N more" is only a count.
  const quiet = expanded && !onClick;
  // A long name gives way; the comma and the count are never cut.
  const text = name ? (
    <>
      <span className="min-w-0 truncate">{name}</span>
      <Keep>
        , {count} more{noun ? ` ${noun}` : ""}
      </Keep>
    </>
  ) : (
    <Keep>{label}</Keep>
  );
  return (
    <div className="mt-auto flex h-8 shrink-0 items-end gap-2 text-xs">
      {label && quiet ? (
        <span className="flex min-w-0 text-subtle-foreground tabular-nums">{text}</span>
      ) : label ? (
        <button
          type="button"
          onClick={onClick ?? (() => expand())}
          className={cn(
            "flex min-w-0 rounded-sm text-left text-subtle-foreground tabular-nums hover:text-foreground",
            ROW_FOCUS_RING,
          )}
        >
          {text}
        </button>
      ) : null}
      {children ? (
        <span className="ml-auto flex shrink-0 items-center gap-2">{children}</span>
      ) : null}
    </div>
  );
}

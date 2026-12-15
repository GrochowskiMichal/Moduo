// The old widget kinds the widget blocks replaced (specs/home-widgets.md,
// assumption 12, AC2). A saved layout opens with each old tile as its
// successor, in place, at the successor's nearest offered size that fits
// (`replaceKind`); the first save then writes the new kind. Each widget block
// adds its own row.

import { replaceKind } from "../engine/grid-engine";
import type { DashboardLayout, UnknownWidgetKind, WidgetType } from "../engine/types";
import { allowedSizesFor } from "./catalog";

interface KindSuccessor {
  /** The kind (or kinds, merging) a block retired: no longer in `WIDGET_TYPES`. */
  from: string | readonly string[];
  to: WidgetType;
}

export const KIND_SUCCESSORS: readonly KindSuccessor[] = [
  // HW-10: the Tasks widget became W09 Focus.
  { from: "tasks", to: "focus" },
];

const asKinds = (from: string | readonly string[]) =>
  (typeof from === "string" ? [from] : from) as readonly UnknownWidgetKind[];

/** A loaded layout with every retired kind turned into its successor. */
export function replaceRetiredKinds(layout: DashboardLayout): DashboardLayout {
  return KIND_SUCCESSORS.reduce(
    (out, { from, to }) => replaceKind(out, asKinds(from), to, allowedSizesFor(to)),
    layout,
  );
}

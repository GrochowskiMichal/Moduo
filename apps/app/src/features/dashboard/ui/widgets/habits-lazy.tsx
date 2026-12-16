// HW-44 — Habits' code loads in its own chunk, only when its tile (or its
// expanded view) is on the page, so it stays out of the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const HabitsWidget = lazy(() =>
  import("./habits-widget").then((m) => ({ default: m.HabitsWidget })),
);
const HabitsExpanded = lazy(() =>
  import("./habits-expanded").then((m) => ({ default: m.HabitsExpanded })),
);

export function HabitsWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <HabitsWidget {...props} />
    </Suspense>
  );
}

export function HabitsExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <HabitsExpanded {...props} />
    </Suspense>
  );
}

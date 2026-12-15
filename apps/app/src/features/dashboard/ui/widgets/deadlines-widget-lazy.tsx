// HW-14 — Deadlines' code loads in its own chunk, only when a Deadlines tile
// (or its expanded view) is on the page, so it stays out of the first-load
// bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const DeadlinesWidget = lazy(() =>
  import("./deadlines-widget").then((m) => ({ default: m.DeadlinesWidget })),
);
const DeadlinesExpanded = lazy(() =>
  import("./deadlines-expanded").then((m) => ({ default: m.DeadlinesExpanded })),
);

export function DeadlinesWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <DeadlinesWidget {...props} />
    </Suspense>
  );
}

export function DeadlinesExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <DeadlinesExpanded {...props} />
    </Suspense>
  );
}

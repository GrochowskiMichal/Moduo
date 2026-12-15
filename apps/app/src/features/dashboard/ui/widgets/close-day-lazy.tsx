// HW-16 — Close the day's code loads in its own chunk, only when a Close the
// day tile (or its expanded view) is on the page, so it stays out of the
// first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const CloseDayWidget = lazy(() =>
  import("./close-day-widget").then((m) => ({ default: m.CloseDayWidget })),
);
const CloseDayExpanded = lazy(() =>
  import("./close-day-expanded").then((m) => ({ default: m.CloseDayExpanded })),
);

export function CloseDayWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <CloseDayWidget {...props} />
    </Suspense>
  );
}

export function CloseDayExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <CloseDayExpanded {...props} />
    </Suspense>
  );
}

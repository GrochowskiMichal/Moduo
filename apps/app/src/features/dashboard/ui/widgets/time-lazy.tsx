// HW-43 — Time's code loads in its own chunk, only when a Time tile (or its
// expanded view) is on the page, so it stays out of the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const TimeWidget = lazy(() => import("./time-widget").then((m) => ({ default: m.TimeWidget })));
const TimeExpanded = lazy(() =>
  import("./time-expanded").then((m) => ({ default: m.TimeExpanded })),
);

export function TimeWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <TimeWidget {...props} />
    </Suspense>
  );
}

export function TimeExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <TimeExpanded {...props} />
    </Suspense>
  );
}

// HW-35 — Activity's code loads in its own chunk, only when an Activity tile
// (or its expanded view) is on the page, so it stays out of the first-load
// bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const ActivityWidget = lazy(() =>
  import("./activity-widget").then((m) => ({ default: m.ActivityWidget })),
);
const ActivityExpanded = lazy(() =>
  import("./activity-expanded").then((m) => ({ default: m.ActivityExpanded })),
);

export function ActivityWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <ActivityWidget {...props} />
    </Suspense>
  );
}

export function ActivityExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <ActivityExpanded {...props} />
    </Suspense>
  );
}

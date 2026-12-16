// HW-50 — Upcoming's code loads in its own chunk, only when an Upcoming tile
// (or its expanded view) is on the page, so it stays out of the first-load
// bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const UpcomingWidget = lazy(() =>
  import("./upcoming-widget").then((m) => ({ default: m.UpcomingWidget })),
);
const UpcomingExpanded = lazy(() =>
  import("./upcoming-expanded").then((m) => ({ default: m.UpcomingExpanded })),
);

export function UpcomingWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <UpcomingWidget {...props} />
    </Suspense>
  );
}

export function UpcomingExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <UpcomingExpanded {...props} />
    </Suspense>
  );
}

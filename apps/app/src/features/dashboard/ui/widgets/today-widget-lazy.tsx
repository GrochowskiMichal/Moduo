// HW-12 — Today's code loads in its own chunk, only when a Today tile (or its
// expanded view) is on the page, so it stays out of the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const TodayWidget = lazy(() => import("./today-widget").then((m) => ({ default: m.TodayWidget })));
const TodayExpanded = lazy(() =>
  import("./today-expanded").then((m) => ({ default: m.TodayExpanded })),
);

export function TodayWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <TodayWidget {...props} />
    </Suspense>
  );
}

export function TodayExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <TodayExpanded {...props} />
    </Suspense>
  );
}

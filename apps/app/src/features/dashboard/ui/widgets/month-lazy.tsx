// HW-52 — Month's code loads in its own chunk, only when a Month tile (or its
// expanded view) is on the page, so it stays out of the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const MonthWidget = lazy(() => import("./month-widget").then((m) => ({ default: m.MonthWidget })));
const MonthExpanded = lazy(() =>
  import("./month-expanded").then((m) => ({ default: m.MonthExpanded })),
);

export function MonthWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <MonthWidget {...props} />
    </Suspense>
  );
}

export function MonthExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <MonthExpanded {...props} />
    </Suspense>
  );
}

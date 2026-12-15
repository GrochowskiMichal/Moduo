// HW-10 — Focus loads in its own chunk, only when a Focus tile (or its box)
// is on the page, so its code stays out of Home's first load.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const FocusWidget = lazy(() => import("./focus-widget").then((m) => ({ default: m.FocusWidget })));
const FocusExpanded = lazy(() =>
  import("./focus-expanded").then((m) => ({ default: m.FocusExpanded })),
);

export function FocusWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <FocusWidget {...props} />
    </Suspense>
  );
}

export function FocusExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <FocusExpanded {...props} />
    </Suspense>
  );
}

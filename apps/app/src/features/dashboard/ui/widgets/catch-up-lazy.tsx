// HW-25 — Catch up's code loads in its own chunk, only when a Catch up tile
// (or its expanded view) is on the page, so it stays out of the first-load
// bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const CatchUpWidget = lazy(() =>
  import("./catch-up-widget").then((m) => ({ default: m.CatchUpWidget })),
);
const CatchUpExpanded = lazy(() =>
  import("./catch-up-expanded").then((m) => ({ default: m.CatchUpExpanded })),
);

export function CatchUpWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <CatchUpWidget {...props} />
    </Suspense>
  );
}

export function CatchUpExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <CatchUpExpanded {...props} />
    </Suspense>
  );
}

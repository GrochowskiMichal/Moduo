// HW-21 — On my plate's code loads in its own chunk, only when an On my plate
// tile (or its expanded view) is on the page, so it stays out of the
// first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const OnMyPlateWidget = lazy(() =>
  import("./on-my-plate-widget").then((m) => ({ default: m.OnMyPlateWidget })),
);
const OnMyPlateExpanded = lazy(() =>
  import("./on-my-plate-expanded").then((m) => ({ default: m.OnMyPlateExpanded })),
);

export function OnMyPlateWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <OnMyPlateWidget {...props} />
    </Suspense>
  );
}

export function OnMyPlateExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <OnMyPlateExpanded {...props} />
    </Suspense>
  );
}

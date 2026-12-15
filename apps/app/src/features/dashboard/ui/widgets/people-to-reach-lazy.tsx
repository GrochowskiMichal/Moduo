// HW-22 — People to reach's code loads in its own chunk, only when its tile
// (or its expanded view) is on the page, so it stays out of the first-load
// bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const PeopleToReachWidget = lazy(() =>
  import("./people-to-reach-widget").then((m) => ({ default: m.PeopleToReachWidget })),
);
const PeopleToReachExpanded = lazy(() =>
  import("./people-to-reach-expanded").then((m) => ({ default: m.PeopleToReachExpanded })),
);

export function PeopleToReachWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <PeopleToReachWidget {...props} />
    </Suspense>
  );
}

export function PeopleToReachExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <PeopleToReachExpanded {...props} />
    </Suspense>
  );
}

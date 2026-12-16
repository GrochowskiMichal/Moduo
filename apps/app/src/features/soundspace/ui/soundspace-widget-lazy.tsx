// The widget's code (rows, picker) loads only when a Soundspace is on the
// page, so it stays out of the first-load bundle; the whole mixer (stage,
// cards) loads with the expanded view (HW-44). The engine and its sound
// generators load later still, on first play (`../store.ts`).

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../dashboard/registry/types";
import type { ExpandedSlotProps } from "../../dashboard/registry/widget-slots";

const SoundspaceWidget = lazy(() =>
  import("./soundspace-widget").then((m) => ({ default: m.SoundspaceWidget })),
);
const SoundspaceExpanded = lazy(() =>
  import("./soundspace-expanded").then((m) => ({ default: m.SoundspaceExpanded })),
);

export function SoundspaceWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <SoundspaceWidget {...props} />
    </Suspense>
  );
}

export function SoundspaceExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <SoundspaceExpanded {...props} />
    </Suspense>
  );
}

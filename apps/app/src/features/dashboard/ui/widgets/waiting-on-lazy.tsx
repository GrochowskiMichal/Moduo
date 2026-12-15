// HW-20 — Waiting on's code loads in its own chunk, only when a Waiting on
// tile (or its expanded view or settings) is on the page, so it stays out of
// the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const WaitingOnWidget = lazy(() =>
  import("./waiting-on-widget").then((m) => ({ default: m.WaitingOnWidget })),
);
const WaitingOnExpanded = lazy(() =>
  import("./waiting-on-expanded").then((m) => ({ default: m.WaitingOnExpanded })),
);
const WaitingOnSettings = lazy(() =>
  import("./waiting-on-expanded").then((m) => ({ default: m.WaitingOnSettings })),
);

export function WaitingOnWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <WaitingOnWidget {...props} />
    </Suspense>
  );
}

export function WaitingOnExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <WaitingOnExpanded {...props} />
    </Suspense>
  );
}

export function WaitingOnSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <WaitingOnSettings {...props} />
    </Suspense>
  );
}

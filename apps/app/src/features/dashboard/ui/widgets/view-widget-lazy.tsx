// HW-15 — the View widget's code loads in its own chunk, only when its tile
// (or its expanded view, or its settings) is on the page, so it stays out of
// the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const ViewWidget = lazy(() => import("./view-widget").then((m) => ({ default: m.ViewWidget })));
const ViewExpanded = lazy(() =>
  import("./view-expanded").then((m) => ({ default: m.ViewExpanded })),
);
const ViewSettings = lazy(() =>
  import("./view-expanded").then((m) => ({ default: m.ViewSettings })),
);

export function ViewWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <ViewWidget {...props} />
    </Suspense>
  );
}

export function ViewExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <ViewExpanded {...props} />
    </Suspense>
  );
}

export function ViewSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <ViewSettings {...props} />
    </Suspense>
  );
}

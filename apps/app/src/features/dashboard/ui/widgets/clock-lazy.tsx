// HW-40 — Clock loads only when a Clock is on the page (or its box opens), so
// its faces, the zone table and the face picker stay out of the first-load
// bundle. The face fonts load later still, when a face first draws in one.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const ClockWidget = lazy(() => import("./clock-widget").then((m) => ({ default: m.ClockWidget })));
const ClockExpanded = lazy(() =>
  import("./clock-expanded").then((m) => ({ default: m.ClockExpanded })),
);
const ClockSettings = lazy(() =>
  import("./clock-expanded").then((m) => ({ default: m.ClockSettings })),
);

export function ClockWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <ClockWidget {...props} />
    </Suspense>
  );
}

export function ClockExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <ClockExpanded {...props} />
    </Suspense>
  );
}

export function ClockSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <ClockSettings {...props} />
    </Suspense>
  );
}

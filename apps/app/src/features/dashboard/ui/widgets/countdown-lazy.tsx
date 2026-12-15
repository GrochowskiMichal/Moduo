// HW-42 — Countdown loads only when a Countdown is on the page (or its box
// opens), so its faces, the item picker and the face picker stay out of the
// first-load bundle. The face fonts load later still, when a face first draws in one.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const CountdownWidget = lazy(() =>
  import("./countdown-widget").then((m) => ({ default: m.CountdownWidget })),
);
const CountdownExpanded = lazy(() =>
  import("./countdown-expanded").then((m) => ({ default: m.CountdownExpanded })),
);
const CountdownSettings = lazy(() =>
  import("./countdown-expanded").then((m) => ({ default: m.CountdownSettings })),
);

export function CountdownWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <CountdownWidget {...props} />
    </Suspense>
  );
}

export function CountdownExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <CountdownExpanded {...props} />
    </Suspense>
  );
}

export function CountdownSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <CountdownSettings {...props} />
    </Suspense>
  );
}

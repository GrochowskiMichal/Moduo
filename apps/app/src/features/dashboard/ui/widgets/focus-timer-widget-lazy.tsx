// HW-11 — the Focus timer's code loads in its own chunk, only when its tile
// (or its expanded view, or its settings) is on the page, so it stays out of
// the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const FocusTimerWidget = lazy(() =>
  import("./focus-timer-widget").then((m) => ({ default: m.FocusTimerWidget })),
);
const FocusTimerExpanded = lazy(() =>
  import("./focus-timer-expanded").then((m) => ({ default: m.FocusTimerExpanded })),
);
const FocusTimerSettings = lazy(() =>
  import("./focus-timer-expanded").then((m) => ({ default: m.FocusTimerSettings })),
);

export function FocusTimerWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <FocusTimerWidget {...props} />
    </Suspense>
  );
}

export function FocusTimerExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <FocusTimerExpanded {...props} />
    </Suspense>
  );
}

export function FocusTimerSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <FocusTimerSettings {...props} />
    </Suspense>
  );
}

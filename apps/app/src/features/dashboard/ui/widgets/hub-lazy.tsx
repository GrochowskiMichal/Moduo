// HW-30 — Hub's code (its shaper, body, expanded view and picker) loads in its
// own chunks, only when a Hub (or a saved Pinned tile) is on the page, so it
// stays out of the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const HubWidget = lazy(() => import("./hub-widget").then((m) => ({ default: m.HubWidget })));
const HubExpanded = lazy(() => import("./hub-expanded").then((m) => ({ default: m.HubExpanded })));
const HubSettings = lazy(() => import("./hub-settings").then((m) => ({ default: m.HubSettings })));

export function HubWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <HubWidget {...props} />
    </Suspense>
  );
}

export function HubExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <HubExpanded {...props} />
    </Suspense>
  );
}

export function HubSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <HubSettings {...props} />
    </Suspense>
  );
}

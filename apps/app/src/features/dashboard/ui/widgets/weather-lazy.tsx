// HW-41 — Weather loads only when a Weather tile is on the page (or its box
// opens), so its faces, icons and the face picker stay out of the first-load
// bundle. The source's read loads on demand too (weather-source.ts).

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const WeatherWidget = lazy(() =>
  import("./weather-widget").then((m) => ({ default: m.WeatherWidget })),
);
const WeatherExpanded = lazy(() =>
  import("./weather-expanded").then((m) => ({ default: m.WeatherExpanded })),
);
const WeatherSettings = lazy(() =>
  import("./weather-expanded").then((m) => ({ default: m.WeatherSettings })),
);

export function WeatherWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <WeatherWidget {...props} />
    </Suspense>
  );
}

export function WeatherExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <WeatherExpanded {...props} />
    </Suspense>
  );
}

export function WeatherSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <WeatherSettings {...props} />
    </Suspense>
  );
}

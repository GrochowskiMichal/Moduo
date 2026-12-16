// HW-47 — Getting started's code loads in its own chunk, only when a Getting
// started tile is on the page, so it stays out of the first-load bundle. It
// has no expanded slot: each step opens its own setup (the studio's note), so
// the box draws the tile large beside its settings.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";

const GettingStartedWidget = lazy(() =>
  import("./getting-started-widget").then((m) => ({ default: m.GettingStartedWidget })),
);

export function GettingStartedWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <GettingStartedWidget {...props} />
    </Suspense>
  );
}

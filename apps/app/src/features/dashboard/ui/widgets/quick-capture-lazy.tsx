// HW-45 — Quick capture's code loads in its own chunk, only when a Quick
// capture tile is on the page, so it stays out of the first-load bundle. It
// has no expanded slot: it is an input (the studio's note), so the box draws
// the tile large beside its settings.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";

const QuickCaptureWidget = lazy(() =>
  import("./quick-capture-widget").then((m) => ({ default: m.QuickCaptureWidget })),
);

export function QuickCaptureWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <QuickCaptureWidget {...props} />
    </Suspense>
  );
}

// HW-13 — Up next's code loads in its own chunk, only when an Up next tile (or
// its expanded view) is on the page, so it stays out of the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const UpNextWidget = lazy(() =>
  import("./up-next-widget").then((m) => ({ default: m.UpNextWidget })),
);
const UpNextExpanded = lazy(() =>
  import("./up-next-expanded").then((m) => ({ default: m.UpNextExpanded })),
);

export function UpNextWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <UpNextWidget {...props} />
    </Suspense>
  );
}

export function UpNextExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <UpNextExpanded {...props} />
    </Suspense>
  );
}

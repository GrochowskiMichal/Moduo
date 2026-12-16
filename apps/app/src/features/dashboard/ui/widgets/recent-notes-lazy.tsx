// HW-36 — Recent notes' code loads in its own chunk, only when a Recent notes
// tile (or its expanded view) is on the page, so it stays out of the
// first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const RecentNotesWidget = lazy(() =>
  import("./recent-notes-widget").then((m) => ({ default: m.RecentNotesWidget })),
);
const RecentNotesExpanded = lazy(() =>
  import("./recent-notes-expanded").then((m) => ({ default: m.RecentNotesExpanded })),
);

export function RecentNotesWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <RecentNotesWidget {...props} />
    </Suspense>
  );
}

export function RecentNotesExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <RecentNotesExpanded {...props} />
    </Suspense>
  );
}

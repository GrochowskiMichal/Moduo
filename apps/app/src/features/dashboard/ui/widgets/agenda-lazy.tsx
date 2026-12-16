// HW-51 — Agenda's code loads in its own chunk, only when an Agenda tile (or
// its expanded view) is on the page, so it stays out of the first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps } from "../../registry/widget-slots";

const AgendaWidget = lazy(() =>
  import("./agenda-widget").then((m) => ({ default: m.AgendaWidget })),
);
const AgendaExpanded = lazy(() =>
  import("./agenda-expanded").then((m) => ({ default: m.AgendaExpanded })),
);

export function AgendaWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <AgendaWidget {...props} />
    </Suspense>
  );
}

export function AgendaExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <AgendaExpanded {...props} />
    </Suspense>
  );
}

// HW-18 — Inbox's code loads in its own chunk, only when its tile (or its
// expanded view, or its settings) is on the page, so it stays out of the
// first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const InboxWidget = lazy(() => import("./inbox-widget").then((m) => ({ default: m.InboxWidget })));
const InboxExpanded = lazy(() =>
  import("./inbox-expanded").then((m) => ({ default: m.InboxExpanded })),
);
const InboxSettings = lazy(() =>
  import("./inbox-expanded").then((m) => ({ default: m.InboxSettings })),
);

export function InboxWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <InboxWidget {...props} />
    </Suspense>
  );
}

export function InboxExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <InboxExpanded {...props} />
    </Suspense>
  );
}

export function InboxSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <InboxSettings {...props} />
    </Suspense>
  );
}

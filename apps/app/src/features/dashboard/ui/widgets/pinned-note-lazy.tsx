// HW-53 — Pinned note's code loads in its own chunk, only when its tile
// (or its expanded view or settings) is on the page, so it stays out of the
// first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const PinnedNoteWidget = lazy(() =>
  import("./pinned-note-widget").then((m) => ({ default: m.PinnedNoteWidget })),
);
const PinnedNoteExpanded = lazy(() =>
  import("./pinned-note-expanded").then((m) => ({ default: m.PinnedNoteExpanded })),
);
const PinnedNoteSettings = lazy(() =>
  import("./pinned-note-settings").then((m) => ({ default: m.PinnedNoteSettings })),
);

export function PinnedNoteWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <PinnedNoteWidget {...props} />
    </Suspense>
  );
}

export function PinnedNoteExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <PinnedNoteExpanded {...props} />
    </Suspense>
  );
}

export function PinnedNoteSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <PinnedNoteSettings {...props} />
    </Suspense>
  );
}

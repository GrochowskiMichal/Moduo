// HW-48 — Project progress's code loads in its own chunk, only when its tile
// (or its expanded view or settings) is on the page, so it stays out of the
// first-load bundle.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";

const ProjectProgressWidget = lazy(() =>
  import("./project-progress-widget").then((m) => ({ default: m.ProjectProgressWidget })),
);
const ProjectProgressExpanded = lazy(() =>
  import("./project-progress-expanded").then((m) => ({ default: m.ProjectProgressExpanded })),
);
const ProjectProgressSettings = lazy(() =>
  import("./project-progress-expanded").then((m) => ({ default: m.ProjectProgressSettings })),
);

export function ProjectProgressWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <ProjectProgressWidget {...props} />
    </Suspense>
  );
}

export function ProjectProgressExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <ProjectProgressExpanded {...props} />
    </Suspense>
  );
}

export function ProjectProgressSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <ProjectProgressSettings {...props} />
    </Suspense>
  );
}

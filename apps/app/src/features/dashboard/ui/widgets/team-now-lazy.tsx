// HW-23 — Team now's code loads in its own chunk, only when its tile (or its
// expanded view or settings) is on the page, so it stays out of the
// first-load bundle. Chat's now line comes with it: the chunk registers
// Chat's hook (team-now.ts) before the body's first render.

import { lazy, Suspense } from "react";

import type { WidgetComponentProps } from "../../registry/types";
import type { ExpandedSlotProps, SettingsFormProps } from "../../registry/widget-slots";
import { registerTeamNow } from "../../team-now";

/** Chat's now line, registered once its code has loaded; if it can't load, rows show the load only. */
const chat = () =>
  import("@/features/chat/home/now-line")
    .then((m) => registerTeamNow(m.useChatTeamNow))
    .catch(() => {});

const TeamNowWidget = lazy(() =>
  Promise.all([import("./team-now-widget"), chat()]).then(([m]) => ({
    default: m.TeamNowWidget,
  })),
);
const TeamNowExpanded = lazy(() =>
  Promise.all([import("./team-now-expanded"), chat()]).then(([m]) => ({
    default: m.TeamNowExpanded,
  })),
);
const TeamNowSettings = lazy(() =>
  import("./team-now-expanded").then((m) => ({ default: m.TeamNowSettings })),
);

export function TeamNowWidgetLazy(props: WidgetComponentProps) {
  return (
    <Suspense fallback={null}>
      <TeamNowWidget {...props} />
    </Suspense>
  );
}

export function TeamNowExpandedLazy(props: ExpandedSlotProps) {
  return (
    <Suspense fallback={null}>
      <TeamNowExpanded {...props} />
    </Suspense>
  );
}

export function TeamNowSettingsLazy(props: SettingsFormProps) {
  return (
    <Suspense fallback={null}>
      <TeamNowSettings {...props} />
    </Suspense>
  );
}

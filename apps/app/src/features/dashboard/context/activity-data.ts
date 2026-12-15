// HW-35 — what a placed Activity tile needs beyond its own two reads (the
// reader's notices and the workspace's recent links), kept out of the data
// context, which sits at its size limit.

import type { DashboardLayout } from "../engine/types";

/**
 * Whether an Activity tile sits on a scoped page: its scope is worked out from
 * the tasks in it (`scopeTaskIds`), so the task store has to be held.
 */
export function activityOnScopedPage(layout: DashboardLayout): boolean {
  return layout.pages.some((p) => !!p.scope && p.widgets.some((w) => w.type === "activity"));
}

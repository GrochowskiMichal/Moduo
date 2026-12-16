// The curated first-run page (spec decision 13, AC6). A brand-new user — no cloud
// row and no local cache — lands on this instead of an empty grid, so Home
// demonstrates the idea immediately: their calendar, their tasks, a place to
// capture a thought, and the time.
//
// Deterministic (fixed ids, no randomness/clock) so the seed is stable and
// round-trips through `sanitizeLayout` unchanged. Widget `config` is left empty
// here; the registry (DB-5) hydrates each type's real default config at render.
// The tiles perfectly tile the 8×4 — no gaps, no overlaps. HW-60's starter
// pages replace this page.

import { type DashboardLayout, LAYOUT_VERSION } from "./types";

/** A fresh default layout: Focus and Upcoming, Today, Up next over Quick capture, Clock. */
export function createDefaultLayout(): DashboardLayout {
  return {
    version: LAYOUT_VERSION,
    pages: [
      {
        id: "home",
        widgets: [
          // Left half: the day's work, the queue's next tasks over the coming days (HW-10).
          { id: "w-focus", type: "focus", size: "4x2", x: 0, y: 0, config: {} },
          { id: "w-upcoming", type: "upcoming", size: "4x2", x: 0, y: 2, config: {} },
          // Top-right — what's on today.
          { id: "w-calendar", type: "today", size: "4x2", x: 4, y: 0, config: {} },
          // Bottom-right-left: what's next, and under it a field to jot a task
          // into (HW-45: Quick capture is 1×1 or 2×1 now).
          { id: "w-up-next", type: "up-next", size: "2x1", x: 4, y: 2, config: {} },
          { id: "w-quick-capture", type: "quick-capture", size: "2x1", x: 4, y: 3, config: {} },
          // Bottom-right-right — the time.
          { id: "w-clock", type: "clock", size: "2x2", x: 6, y: 2, config: {} },
        ],
      },
    ],
  };
}

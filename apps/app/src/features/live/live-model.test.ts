import { describe, expect, it } from "@rstest/core";

import { LIVE_ORDER, liveCapsules } from "./live-model";
import type { FocusInput } from "./live-words";

const focus: FocusInput = {
  active: true,
  elsewhere: false,
  running: true,
  timer: "per_task",
  phase: "work",
  longBreak: false,
  bigClock: 1122,
  phaseSeconds: 0,
  taskId: "t1",
  taskTitle: "Write the Q4 brief",
  awaySpan: null,
  unsaved: false,
};

describe("liveCapsules (AC1)", () => {
  it("orders capsules and leaves the centre empty", () => {
    expect(liveCapsules({})).toEqual([]);
    expect(
      liveCapsules({
        offline: { offline: false, pending: 0, syncError: null },
        focus: { ...focus, active: false },
        soundspace: null,
      }),
    ).toEqual([]);

    // Given in any order, they come back Offline, Focus, Soundspace.
    const all = liveCapsules({
      soundspace: { mixName: "Deep focus", playing: true },
      focus,
      offline: { offline: true, pending: 2, syncError: null },
    });
    expect(all.map((c) => c.kind)).toEqual(["offline", "focus", "soundspace"]);
    // The fixed order of all five, with Meeting and Agents (LC-2) in between.
    expect(LIVE_ORDER).toEqual(["offline", "meeting", "focus", "agents", "soundspace"]);
    // At most one per kind.
    expect(new Set(all.map((c) => c.kind)).size).toBe(all.length);
  });
});

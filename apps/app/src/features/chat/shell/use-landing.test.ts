// A jump from inside Chat waits for its link; one whose link never comes stops
// holding later landings (the review's "a jump that never lands" finding).

import { describe, expect, it } from "@rstest/core";

import { JUMP_WAIT_MS, pendingJumpStep } from "./use-landing";

describe("pendingJumpStep", () => {
  const jump = { id: "new", from: "old", at: 1_000 };

  it("waits while the link still names the message the jump started from", () => {
    expect(pendingJumpStep(jump, "old", 1_100)).toBe("wait");
  });

  it("clears once the link names the jump's message", () => {
    expect(pendingJumpStep(jump, "new", 1_100)).toBe("clear");
  });

  it("a jump that never landed stops holding a later landing", () => {
    // Dropped: it stops holding, and the old link (landed already) does not land again.
    expect(pendingJumpStep(jump, "old", 1_000 + JUMP_WAIT_MS)).toBe("dropped");
  });

  it("nothing pending: land", () => {
    expect(pendingJumpStep(null, "old", 0)).toBe("none");
  });
});

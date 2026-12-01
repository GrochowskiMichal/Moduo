// The frame's selection store: the last frame's text for its conversation, cleared by the
// frame that set it or when the conversation changes.

import { afterEach, describe, expect, it } from "@rstest/core";

import {
  clearFrameSelection,
  FRAME_SELECTION_HANDOFF_MS,
  frameSelection,
  leaveFrameSelection,
  readerExcerpt,
  setFrameSelection,
} from "./frame-selection";

afterEach(() => {
  clearFrameSelection("t1");
  clearFrameSelection("t2");
});

describe("the frame's selection", () => {
  it("keeps the last frame's text for its conversation only", () => {
    setFrameSelection("t1", "m1", "first");
    setFrameSelection("t1", "m2", "second");
    expect(frameSelection("t1")).toBe("second");
    expect(frameSelection("t2")).toBe("");
    expect(readerExcerpt("t1")).toBe("second");
  });

  it("an empty post clears it only from the frame that set it", () => {
    setFrameSelection("t1", "m2", "second");
    setFrameSelection("t1", "m1", "");
    expect(frameSelection("t1")).toBe("second");
    setFrameSelection("t1", "m2", "");
    expect(frameSelection("t1")).toBe("");
  });

  it("goes when the conversation changes", () => {
    setFrameSelection("t1", "m1", "first");
    clearFrameSelection("t2");
    expect(frameSelection("t1")).toBe("first");
    clearFrameSelection("t1");
    expect(frameSelection("t1")).toBe("");
  });

  it("after focus leaves the frame, counts only for the hand-off, and again once back (E14)", () => {
    setFrameSelection("t1", "m1", "first");
    leaveFrameSelection("t1", "m1", "first", 1_000);
    expect(frameSelection("t1", 1_000 + FRAME_SELECTION_HANDOFF_MS)).toBe("first");
    expect(frameSelection("t1", 1_001 + FRAME_SELECTION_HANDOFF_MS)).toBe("");
    setFrameSelection("t1", "m1", "first");
    expect(frameSelection("t1", 1_000_000)).toBe("first");
  });
});

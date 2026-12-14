// The Offline capsule's quiet delay (dock and island, Maciej's call 1 c,
// 2026-12-07): online, a change on its way out shows in the bar only once it
// has waited PENDING_QUIET_MS.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, renderHook } from "@testing-library/react";

import { PENDING_QUIET_MS } from "./live-words";
import { useWaitedLong } from "./use-waited-long";

beforeEach(() => {
  rs.useFakeTimers();
});

afterEach(() => {
  cleanup();
  rs.useRealTimers();
});

describe("useWaitedLong", () => {
  it("stays false while nothing waits", () => {
    const { result } = renderHook(() => useWaitedLong(0));
    act(() => {
      rs.advanceTimersByTime(PENDING_QUIET_MS * 2);
    });
    expect(result.current).toBe(false);
  });

  it("turns true once a change has waited the quiet time, and resets when all is sent", () => {
    const { result, rerender } = renderHook(({ pending }) => useWaitedLong(pending), {
      initialProps: { pending: 1 },
    });
    expect(result.current).toBe(false);

    act(() => {
      rs.advanceTimersByTime(PENDING_QUIET_MS - 1);
    });
    expect(result.current).toBe(false);

    // A second change while the first still waits doesn't restart the clock.
    rerender({ pending: 2 });
    act(() => {
      rs.advanceTimersByTime(1);
    });
    expect(result.current).toBe(true);

    // All sent: false at once, and the next change waits afresh.
    rerender({ pending: 0 });
    expect(result.current).toBe(false);
    rerender({ pending: 1 });
    expect(result.current).toBe(false);
    act(() => {
      rs.advanceTimersByTime(PENDING_QUIET_MS);
    });
    expect(result.current).toBe(true);
  });

  it("a change sent before the quiet time never shows", () => {
    const { result, rerender } = renderHook(({ pending }) => useWaitedLong(pending), {
      initialProps: { pending: 1 },
    });
    act(() => {
      rs.advanceTimersByTime(800);
    });
    rerender({ pending: 0 });
    act(() => {
      rs.advanceTimersByTime(PENDING_QUIET_MS * 2);
    });
    expect(result.current).toBe(false);
  });
});

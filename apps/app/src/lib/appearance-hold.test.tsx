// Themes call 31: a cloud value that lands mid-drag doesn't snap the slider
// back. Previewed keys stay on top until the release push.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, renderHook } from "@testing-library/react";

const sync = rs.hoisted(() => ({
  apply: null as null | ((value: Record<string, unknown>, userId?: string) => void),
  pushed: [] as Array<Record<string, unknown>>,
}));
rs.mock("./prefs-sync", () => ({
  useDomainSync: (opts: { apply: (value: Record<string, unknown>, userId?: string) => void }) => {
    sync.apply = opts.apply;
    return { pushLocalChange: (v: Record<string, unknown>) => sync.pushed.push(v) };
  },
}));

import { PREVIEW_HOLD_MS, resetAppearanceForTest, useAppearance } from "./appearance";

beforeEach(() => {
  localStorage.clear();
  resetAppearanceForTest();
  sync.apply = null;
  sync.pushed = [];
});
afterEach(() => {
  rs.useRealTimers();
});

function cloud(value: Record<string, unknown>, userId = "me") {
  act(() => {
    sync.apply?.(value, userId);
  });
}

describe("a cloud value during a slider drag", () => {
  it("keeps the previewed keys and takes the rest", () => {
    const { result } = renderHook(() => useAppearance());
    act(() => {
      result.current.previewAppearance({ accentHue: 200 });
    });
    cloud({ accentHue: 40, radius: "round" });
    expect(result.current.appearance.accentHue).toBe(200);
    expect(result.current.appearance.radius).toBe("round");

    // Release pushes the dragged value and lets go of the hold.
    act(() => {
      result.current.setAppearance({ accentHue: 210 });
    });
    expect(sync.pushed.at(-1)?.accentHue).toBe(210);
    cloud({ accentHue: 40 });
    expect(result.current.appearance.accentHue).toBe(40);
  });

  it("lets go of a hold that was never pushed after a while", () => {
    rs.useFakeTimers();
    const { result } = renderHook(() => useAppearance());
    act(() => {
      result.current.previewAppearance({ accentHue: 200 });
    });
    rs.setSystemTime(Date.now() + PREVIEW_HOLD_MS + 1);
    cloud({ accentHue: 40 });
    expect(result.current.appearance.accentHue).toBe(40);
  });

  it("drops the hold when another person's value arrives", () => {
    const { result } = renderHook(() => useAppearance());
    cloud({ accentHue: 245 }, "me");
    act(() => {
      result.current.previewAppearance({ accentHue: 200 });
    });
    cloud({ accentHue: 40 }, "someone-else");
    expect(result.current.appearance.accentHue).toBe(40);
  });
});

// The right panel's wider mode (chat final, call 7): a reply chain opens the
// panel at about 420 px, keeps the width you drag, and the panel goes back to
// its usual width after, without remounting anything.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { renderHook } from "@testing-library/react";

import { modeWidthKey, useRightMode } from "./feature-panels-right-mode";

const PREFIX = "moduo:panels-layout:v2:chat";

afterEach(() => window.localStorage.clear());

function fakePanel(px: number) {
  let width = px;
  const resize = rs.fn((size: number | string) => {
    width = typeof size === "number" ? size : Number.parseFloat(size);
  });
  return {
    handle: {
      resize,
      getSize: () => ({ inPixels: width, asPercentage: 0 }),
      collapse: () => {},
      expand: () => {},
      isCollapsed: () => false,
    },
    resize,
  };
}

function setup(px = 300) {
  const panel = fakePanel(px);
  const hook = renderHook(
    ({ mode }: { mode: { key: string; size: string } | null }) => {
      const wide = useRightMode(PREFIX, mode, true);
      wide.panelRef.current = panel.handle;
      return wide;
    },
    { initialProps: { mode: null as { key: string; size: string } | null } },
  );
  return { hook, panel };
}

const CHAIN = { key: "chain", size: "420px" };

describe("useRightMode", () => {
  it("a chain opens it at 420 px, and closing it goes back to the usual width", () => {
    const { hook, panel } = setup(300);
    hook.rerender({ mode: CHAIN });
    expect(panel.resize).toHaveBeenLastCalledWith("420px");
    expect(hook.result.current.inMode()).toBe(true);
    hook.rerender({ mode: null });
    expect(panel.resize).toHaveBeenLastCalledWith(300);
    expect(hook.result.current.inMode()).toBe(false);
  });

  it("the width you drag in the mode is kept for the next chain; its own resize isn't", () => {
    let now = 1_000;
    const clock = rs.spyOn(Date, "now").mockImplementation(() => now);
    const { hook, panel } = setup(300);
    hook.rerender({ mode: CHAIN });
    // The layout change from opening at 420 px: not a width you chose.
    hook.result.current.remember();
    expect(window.localStorage.getItem(modeWidthKey(PREFIX, "chain"))).toBeNull();
    now += 5_000;
    panel.handle.resize(510);
    hook.result.current.remember();
    clock.mockRestore();
    expect(window.localStorage.getItem(modeWidthKey(PREFIX, "chain"))).toBe("510");
    hook.rerender({ mode: null });
    hook.rerender({ mode: CHAIN });
    expect(panel.resize).toHaveBeenLastCalledWith(510);
  });
});

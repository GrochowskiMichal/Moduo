// The bottom bar's presence and its open surfaces are counts, not flags: the
// shell mounts more than once during boot and a workspace switch.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, renderHook } from "@testing-library/react";
import { StrictMode } from "react";

import {
  useBottomBarPresent,
  useBottomBarSurfaceOpen,
  useMarkBottomBar,
  useMarkBottomBarSurface,
} from "./bottom-bar-presence";

afterEach(cleanup);

function Bar() {
  useMarkBottomBar();
  return null;
}

function Surface({ open }: { open: boolean }) {
  useMarkBottomBarSurface(open);
  return null;
}

describe("bottom bar presence", () => {
  it("stays present while any bar is mounted, StrictMode's double mount included", () => {
    const present = renderHook(() => useBottomBarPresent());
    expect(present.result.current).toBe(false);

    const first = render(
      <StrictMode>
        <Bar />
      </StrictMode>,
    );
    const second = render(<Bar />);
    present.rerender();
    expect(present.result.current).toBe(true);

    first.unmount();
    present.rerender();
    expect(present.result.current).toBe(true);

    second.unmount();
    present.rerender();
    expect(present.result.current).toBe(false);
  });

  it("a surface counts only while open", () => {
    const open = renderHook(() => useBottomBarSurfaceOpen());
    const view = render(<Surface open={false} />);
    open.rerender();
    expect(open.result.current).toBe(false);

    view.rerender(<Surface open />);
    open.rerender();
    expect(open.result.current).toBe(true);

    view.rerender(<Surface open={false} />);
    open.rerender();
    expect(open.result.current).toBe(false);

    // Unmounted while open: it lets go.
    view.rerender(<Surface open />);
    view.unmount();
    open.rerender();
    expect(open.result.current).toBe(false);
  });
});

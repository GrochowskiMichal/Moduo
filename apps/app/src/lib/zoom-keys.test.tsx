// AC10 (TH-6): the desktop app's ⌘+ ⌘− ⌘0, with the event shapes a real keyboard
// sends. Each press steps exactly once; in a browser nothing is bound.
import { afterEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import { isMacPlatform } from "./hotkeys";
import { getZoom, resetZoomForTest } from "./zoom";
import { useZoomKeys } from "./zoom-keys";

afterEach(cleanup);

function Keys() {
  useZoomKeys();
  return null;
}

let applied: number[] = [];

function mount(supported: boolean) {
  applied = [];
  resetZoomForTest({
    enabled: () => supported,
    storage: () => null,
    apply: async (scale) => {
      applied.push(scale);
    },
  });
  render(<Keys />);
}

const mod = () => (isMacPlatform() ? { metaKey: true } : { ctrlKey: true });

function press(init: KeyboardEventInit, target: EventTarget = document.body) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...mod(),
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("useZoomKeys", () => {
  it("⌘= (the unshifted ⌘+) steps up once", async () => {
    mount(true);
    const event = press({ key: "=", code: "Equal" });
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(getZoom()).toBe(110);
    expect(applied).toEqual([1.1]);
  });

  it("⌘⇧= delivered as '+' steps up once", async () => {
    mount(true);
    press({ key: "+", code: "Equal", shiftKey: true });
    await settle();
    expect(applied).toEqual([1.1]);
  });

  it("⌘⇧= delivered as '=' with Shift steps up once", async () => {
    mount(true);
    press({ key: "=", code: "Equal", shiftKey: true });
    await settle();
    expect(applied).toEqual([1.1]);
  });

  it("the keypad's + and − step once each", async () => {
    mount(true);
    press({ key: "+", code: "NumpadAdd" });
    await settle();
    press({ key: "-", code: "NumpadSubtract" });
    await settle();
    expect(applied).toEqual([1.1, 1]);
  });

  it("⌘− steps down once and ⌘0 resets", async () => {
    mount(true);
    press({ key: "-", code: "Minus" });
    await settle();
    press({ key: "-", code: "Minus" });
    await settle();
    expect(getZoom()).toBe(80);
    press({ key: "0", code: "Digit0" });
    await settle();
    expect(getZoom()).toBe(100);
    expect(applied).toEqual([0.9, 0.8, 1]);
  });

  it("works from a text field too", async () => {
    mount(true);
    const input = document.createElement("input");
    document.body.appendChild(input);
    try {
      press({ key: "=", code: "Equal" }, input);
      await settle();
      expect(getZoom()).toBe(110);
    } finally {
      input.remove();
    }
  });

  it("binds nothing in a browser, so the browser zooms", async () => {
    mount(false);
    const event = press({ key: "=", code: "Equal" });
    const reset = press({ key: "0", code: "Digit0" });
    await settle();
    expect(event.defaultPrevented).toBe(false);
    expect(reset.defaultPrevented).toBe(false);
    expect(applied).toEqual([]);
  });
});

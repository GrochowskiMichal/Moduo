// The `@ # /` menu keeps inside its host (the capture dialog, else the window):
// at the caret when it fits, pulled left when it would run past the right edge.

import { describe, expect, it } from "@rstest/core";

import { menuLeftWithin, placeMenu } from "./mention-menu-plugin";

// Chat fixes A, item 1: a composer at the window's foot flips the menu up. It
// sat a full menu's height (320) above the caret, so a short menu hung far
// away; it now sits on the caret by its bottom edge.
describe("placeMenu", () => {
  it("below the caret when a full menu fits there", () => {
    expect(placeMenu({ top: 100, bottom: 120 }, 900)).toEqual({ top: 128 });
  });

  it("flipped above: anchored by its bottom edge, 8 px over the caret", () => {
    // The chat composer: caret at y 804–826 in a 900 px window.
    const place = placeMenu({ top: 804, bottom: 826 }, 900);
    expect(place).toEqual({ bottom: 900 - 804 + 8 });
    expect("top" in place).toBe(false);
  });

  it("caps the height when neither side has a full menu's room", () => {
    // 400 px window, caret in the middle: 172 above, 192 below → below wins.
    expect(placeMenu({ top: 192, bottom: 208 }, 400)).toEqual({ top: 216, maxHeight: 172 });
    // Caret low in a short window: more room above → above, capped.
    expect(placeMenu({ top: 300, bottom: 320 }, 400)).toEqual({ bottom: 108, maxHeight: 280 });
  });
});

describe("menuLeftWithin", () => {
  it("sits at the caret when the menu fits", () => {
    expect(menuLeftWithin(500, 240, 440, 1000)).toBe(500);
  });

  it("pulls left so the menu ends at the dialog's right edge", () => {
    // The capture's tag menu: caret near the dialog's right edge (999).
    expect(menuLeftWithin(900, 240, 441, 999)).toBe(759);
  });

  it("uses the drawn width, not the minimum", () => {
    expect(menuLeftWithin(900, 300, 441, 999)).toBe(699);
  });

  it("never goes past the left edge when the host is narrower than the menu", () => {
    expect(menuLeftWithin(300, 400, 280, 600)).toBe(280);
  });
});

// SN-2: "Press keys…" writes a key the way the table does.

import { describe, expect, it } from "@rstest/core";

import { hotkeyFromEvent } from "./record";

const press = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("hotkeyFromEvent", () => {
  it("writes keys as the table does", () => {
    expect(
      hotkeyFromEvent(press({ key: "T", code: "KeyT", metaKey: true, shiftKey: true }), true),
    ).toBe("Mod+Shift+T");
    expect(hotkeyFromEvent(press({ key: "t", code: "KeyT", ctrlKey: true }), false)).toBe("Mod+T");
    expect(hotkeyFromEvent(press({ key: "?", code: "Slash", shiftKey: true }), true)).toBe(
      "Shift+/",
    );
    // A Polish layout's ⌥N types ń: the physical key is recorded.
    expect(hotkeyFromEvent(press({ key: "ń", code: "KeyN", altKey: true }), true)).toBe("Alt+N");
    expect(hotkeyFromEvent(press({ key: " ", code: "Space" }), true)).toBe("Space");
    expect(hotkeyFromEvent(press({ key: "ArrowUp", code: "ArrowUp", altKey: true }), true)).toBe(
      "Alt+ArrowUp",
    );
  });

  it("ignores a lone modifier and an input method still composing", () => {
    expect(
      hotkeyFromEvent(press({ key: "Meta", code: "MetaLeft", metaKey: true }), true),
    ).toBeNull();
    expect(
      hotkeyFromEvent(press({ key: "Shift", code: "ShiftLeft", shiftKey: true }), true),
    ).toBeNull();
    expect(hotkeyFromEvent(press({ key: "n", code: "KeyN", isComposing: true }), true)).toBeNull();
  });
});

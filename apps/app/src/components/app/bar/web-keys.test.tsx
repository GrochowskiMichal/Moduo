// AC40: on the web build New is ⌥N and the bar's numbers are ⌥1–7, bound and shown that way;
// inside the bar's line ⌥N types a letter where the layout makes one (ń).
// SN-2 adds the display half (tooltips, the ? sheet) as its own describe below.
import { describe, expect, it } from "@rstest/core";

import { barKeyAction, type BarKeyEvent, holdLabel, numberLabel, verbLabel } from "./keys";

const press = (code: string, key: string, mods: Partial<BarKeyEvent> = {}): BarKeyEvent => ({
  code,
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

const mac = { isMac: true, web: false };
const macWeb = { isMac: true, web: true };
const winWeb = { isMac: false, web: true };

describe("binding: ⌥N and ⌥1–7 outside Tauri", () => {
  it("⌘K is Search and ⌘N is New in the desktop app; ⌘3 picks the third tab", () => {
    expect(barKeyAction(press("KeyK", "k", { metaKey: true }), mac)).toEqual({
      type: "verb",
      verb: "find",
    });
    expect(barKeyAction(press("KeyN", "n", { metaKey: true }), mac)).toEqual({
      type: "verb",
      verb: "new",
    });
    expect(barKeyAction(press("Digit3", "3", { metaKey: true }), mac)).toEqual({
      type: "number",
      n: 3,
    });
    // ⌥3 types in the desktop app; ⌘8 is past the list; ⌘⇧3 is something else.
    expect(barKeyAction(press("Digit3", "£", { altKey: true }), mac)).toBeNull();
    expect(barKeyAction(press("Digit8", "8", { metaKey: true }), mac)).toBeNull();
    expect(barKeyAction(press("Digit3", "#", { metaKey: true, shiftKey: true }), mac)).toBeNull();
  });

  it("digits match the physical key, so ⌘3 works on AZERTY", () => {
    expect(barKeyAction(press("Digit3", "\"", { metaKey: true }), mac)).toEqual({
      type: "number",
      n: 3,
    });
  });

  it("in the browser ⌥N is New and ⌥1–7 pick a module; Search stays ⌘K", () => {
    expect(barKeyAction(press("KeyN", "Dead", { altKey: true }), macWeb)).toEqual({
      type: "verb",
      verb: "new",
    });
    expect(barKeyAction(press("Digit5", "∞", { altKey: true }), macWeb)).toEqual({
      type: "number",
      n: 5,
    });
    expect(barKeyAction(press("Digit2", "2", { altKey: true }), winWeb)).toEqual({
      type: "number",
      n: 2,
    });
    expect(barKeyAction(press("KeyK", "k", { ctrlKey: true }), winWeb)).toEqual({
      type: "verb",
      verb: "find",
    });
  });

  it("inside the line ⌥N types ń where the layout makes it", () => {
    expect(barKeyAction(press("KeyN", "ń", { altKey: true }), macWeb)).toBeNull();
    expect(barKeyAction(press("KeyN", "ń", { altKey: true }), winWeb)).toBeNull();
  });

  it("shows ⌥ in the browser and ⌘ in the desktop app", () => {
    expect(numberLabel(3, macWeb)).toBe("⌥3");
    expect(numberLabel(3, mac)).toBe("⌘3");
    expect(numberLabel(3, { isMac: false, web: false })).toBe("Ctrl 3");
    expect(holdLabel(macWeb)).toBe("⌥");
    expect(holdLabel(mac)).toBe("⌘");
    expect(verbLabel("new", macWeb)).toBe("⌥N");
    expect(verbLabel("new", mac)).toBe("⌘N");
    expect(verbLabel("find", macWeb)).toBe("⌘K");
  });
});

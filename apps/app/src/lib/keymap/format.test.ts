// SN-1: the hand-kept SHORTCUTS list is gone; every key it showed reads exactly as it did,
// now from the key table (tooltips, menus, aria labels and the teaching tasks' titles
// carry these strings).
import { describe, expect, it } from "@rstest/core";

import { SHORTCUT_IDS, shortcutLabel } from "../shortcuts";
import { formatKey } from "./format";

// id, Mac, Windows, Mac in a browser, Windows in a browser: as the old list wrote them.
const BEFORE = [
  ["palette", "⌘K", "Ctrl K", "⌘K", "Ctrl K"],
  ["capture", "⌘⇧K", "Ctrl Shift K", "⌘⇧K", "Ctrl Shift K"],
  ["new-item", "⌘N", "Ctrl N", "⌥N", "Alt N"],
  ["new-note", "⌘⇧N", "Ctrl Shift N", "⌥⇧N", "Alt Shift N"],
  ["settings", "⌘,", "Ctrl ,", "⌘,", "Ctrl ,"],
  ["workspace-switcher", "⌘⇧W", "Ctrl Shift W", "⌘⇧W", "Ctrl Shift W"],
  ["notifications", "⌘/", "Ctrl /", "⌘/", "Ctrl /"],
  ["help", "?", "?", "?", "?"],
  ["module-1", "⌘1", "Ctrl 1", "⌘1", "Ctrl 1"],
  ["module-2", "⌘2", "Ctrl 2", "⌘2", "Ctrl 2"],
  ["module-3", "⌘3", "Ctrl 3", "⌘3", "Ctrl 3"],
  ["module-4", "⌘4", "Ctrl 4", "⌘4", "Ctrl 4"],
  ["module-5", "⌘5", "Ctrl 5", "⌘5", "Ctrl 5"],
  ["module-6", "⌘6", "Ctrl 6", "⌘6", "Ctrl 6"],
  ["module-7", "⌘7", "Ctrl 7", "⌘7", "Ctrl 7"],
] as const;

describe("key display", () => {
  it("reads every global shortcut as the old list did", () => {
    expect(BEFORE.map(([id]) => id)).toEqual([...SHORTCUT_IDS]);
    for (const [id, mac, other, webMac, webOther] of BEFORE) {
      expect([
        shortcutLabel(id, true, false),
        shortcutLabel(id, false, false),
        shortcutLabel(id, true, true),
        shortcutLabel(id, false, true),
      ]).toEqual([mac, other, webMac, webOther]);
    }
  });

  it("writes zoom, full screen, arrows and chords", () => {
    expect(formatKey("Mod+=", true)).toBe("⌘+");
    expect(formatKey("Mod++", false)).toBe("Ctrl +");
    expect(formatKey("Mod+-", true)).toBe("⌘−");
    expect(formatKey("Control+Meta+F", true)).toBe("⌃⌘F");
    expect(formatKey("Alt+Shift+ArrowDown", true)).toBe("⌥⇧↓");
    expect(formatKey("Alt+Shift+ArrowDown", false)).toBe("Alt Shift ↓");
    expect(formatKey(["G", "I"], true)).toBe("G I");
    expect(formatKey("Escape", false)).toBe("Esc");
    // As Mail's legend writes them: Delete is #, Assign is @.
    expect(formatKey("Shift+3", true)).toBe("#");
    expect(formatKey("Shift+2", false)).toBe("@");
  });
});

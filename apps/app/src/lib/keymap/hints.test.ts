// SN-2 (AC6): "Show keyboard hints" off marks the page, and global.css hides the key hints
// (beside menu items, in tooltips, anything carrying data-key-hint) from that mark.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it } from "@rstest/core";

import { applyKeyHints, KEY_HINTS_ATTRIBUTE } from "./hints";

afterEach(() => document.documentElement.removeAttribute(KEY_HINTS_ATTRIBUTE));

describe("applyKeyHints", () => {
  it("marks the page while hints are off, and clears the mark when they're on", () => {
    applyKeyHints(false);
    expect(document.documentElement.getAttribute(KEY_HINTS_ATTRIBUTE)).toBe("off");
    applyKeyHints(true);
    expect(document.documentElement.hasAttribute(KEY_HINTS_ATTRIBUTE)).toBe(false);
  });

  it("global.css hides tooltips' keys, menu shortcuts and data-key-hint from the mark", () => {
    const css = readFileSync(resolve(__dirname, "../../global.css"), "utf8");
    for (const target of [
      "[data-key-hint]",
      '[data-slot="tooltip-content"] kbd',
      '[data-slot="dropdown-menu-shortcut"]',
      '[data-slot="context-menu-shortcut"]',
    ])
      expect(css).toContain(`:root[data-key-hints="off"] ${target}`);
  });
});

// HW-7 — a widget's name lives in its config; blank (or anything not text) is no name.

import { describe, expect, it } from "@rstest/core";

import { NAME_MAX, namePatch, widgetName } from "./widget-settings";

describe("widgetName", () => {
  it("is the trimmed name, or null when blank or not text", () => {
    expect(widgetName({ name: "  Client calls " })).toBe("Client calls");
    expect(widgetName({ name: "   " })).toBeNull();
    expect(widgetName({ name: "" })).toBeNull();
    expect(widgetName({ name: 42 })).toBeNull();
    expect(widgetName({})).toBeNull();
  });

  it("never runs past the field's limit, even from a hand-edited row", () => {
    expect(widgetName({ name: "x".repeat(NAME_MAX + 20) })).toHaveLength(NAME_MAX);
  });
});

describe("namePatch", () => {
  it("saves the trimmed name; a blank one clears it", () => {
    expect(namePatch(" Client calls ")).toEqual({ name: "Client calls" });
    expect(widgetName(namePatch("  "))).toBeNull();
  });
});

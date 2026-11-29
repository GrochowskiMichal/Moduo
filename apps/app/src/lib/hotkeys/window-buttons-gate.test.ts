// The top bar's own window buttons (MV4-13) stay off on a real Windows app until the
// desktop window drops its native buttons (Mike's lane), so today's app never shows two
// sets. Only the dev Windows look draws them.
import { afterEach, describe, expect, it } from "@rstest/core";

import { drawsWindowButtons } from "./use-app-hotkeys";

const tauri = globalThis as { __TAURI_INTERNALS__?: unknown };

afterEach(() => {
  window.localStorage.removeItem("moduo:mail:platform");
  delete tauri.__TAURI_INTERNALS__;
});

describe("the top bar's window buttons", () => {
  it("stay off in the desktop app, where the window still has its own buttons", () => {
    tauri.__TAURI_INTERNALS__ = {};
    expect(drawsWindowButtons()).toBe(false);
  });

  it("show only in the dev world's Windows look", () => {
    window.localStorage.setItem("moduo:mail:platform", "windows");
    expect(drawsWindowButtons()).toBe(process.env.NODE_ENV === "development");
  });
});

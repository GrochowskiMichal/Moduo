// TH-6 (AC12 desktop): the window colour starts on the stored canvas and follows
// later surface changes, in order, through the theme-color meta.
import { describe, expect, it, rs } from "@rstest/core";

const h = rs.hoisted(() => ({ sets: [] as string[], fail: false }));

rs.mock("./runtime", () => ({ isTauriRuntime: () => true }));
rs.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    setBackgroundColor: async (hex: string) => {
      await Promise.resolve();
      if (h.fail) throw new Error("not allowed");
      h.sets.push(hex);
    },
  }),
}));

import { startWindowBackground } from "./window-background";

async function flush() {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("startWindowBackground", () => {
  it("sets the stored canvas, then follows each change in order", async () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = "#f5f5f4";
    document.head.appendChild(meta);

    await startWindowBackground();
    expect(h.sets).toEqual(["#f5f5f4"]);

    // Two flips with both sets in flight: they land in order, the last one stays.
    meta.content = "#0b0b0b";
    await Promise.resolve();
    meta.content = "#000000";
    await flush();
    expect(h.sets).toEqual(["#f5f5f4", "#0b0b0b", "#000000"]);

    // Unrelated head changes (a lazy chunk's <link>) set nothing.
    document.head.appendChild(document.createElement("link"));
    await flush();
    expect(h.sets).toHaveLength(3);

    // A refused set logs and never throws.
    h.fail = true;
    const original = console.error;
    console.error = () => {};
    try {
      meta.content = "#ffffff";
      await flush();
    } finally {
      console.error = original;
    }
    expect(h.sets).toHaveLength(3);
    meta.remove();
  });
});

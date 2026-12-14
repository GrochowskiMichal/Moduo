// TH-6 (AC12 desktop, AC10): the stored window colour and zoom are set before
// the hidden window shows, and still set after a UI bundle reload, which leaves
// the window as it was.
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, renderHook } from "@testing-library/react";

const h = rs.hoisted(() => ({ log: [] as string[], rejectZoom: false }));

rs.mock("./runtime", () => ({ isTauriRuntime: () => true }));
rs.mock("./zoom", () => ({
  startZoom: async () => {
    await Promise.resolve();
    if (h.rejectZoom) throw new Error("refused");
    h.log.push("zoom");
  },
}));
rs.mock("./window-background", () => ({
  startWindowBackground: async () => {
    await Promise.resolve();
    h.log.push("background");
  },
}));
rs.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    show: async () => {
      h.log.push("show");
    },
  }),
}));

import { useShowWindowAfterFirstCommit } from "./show-window";

afterEach(() => {
  cleanup();
  h.log.length = 0;
  sessionStorage.clear();
});

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("useShowWindowAfterFirstCommit · launch order", () => {
  it("sets the window colour and zoom before showing the window", async () => {
    renderHook(() => useShowWindowAfterFirstCommit());
    await settle();
    expect(h.log).toHaveLength(3);
    expect(h.log[2]).toBe("show");
    expect([...h.log].sort()).toEqual(["background", "show", "zoom"]);
  });

  it("shows the window even when a start rejects", async () => {
    h.rejectZoom = true;
    try {
      renderHook(() => useShowWindowAfterFirstCommit());
      await settle();
      expect(h.log).toContain("show");
    } finally {
      h.rejectZoom = false;
    }
  });

  it("still sets them after a bundle reload, without showing the window", async () => {
    sessionStorage.setItem("moduo:bundle-reload", "1");
    renderHook(() => useShowWindowAfterFirstCommit());
    await settle();
    expect([...h.log].sort()).toEqual(["background", "zoom"]);
  });
});

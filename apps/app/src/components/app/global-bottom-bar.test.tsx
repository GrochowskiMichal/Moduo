// The bottom bar is what's going on (dock and island DI3.1, LC-3): Search and
// New moved to the top bar, Quick capture lost its button (DI3.3). Their keys
// keep working from anywhere.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";

import { onShortcut, type ShortcutId, useGlobalShortcuts } from "../../lib/shortcuts";
import { Toaster } from "../ui/sonner";
import { TooltipProvider } from "../ui/tooltip";
import { GlobalBottomBar } from "./global-bottom-bar";

beforeAll(() => {
  // ⌘ on every platform in these tests.
  Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true });
});

afterEach(cleanup);

function GlobalKeys() {
  useGlobalShortcuts();
  return null;
}

function press(init: KeyboardEventInit) {
  const target = document.activeElement ?? document.body;
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  });
}

describe("bottom bar (AC7)", () => {
  it("no search, new or capture buttons", () => {
    render(
      <TooltipProvider>
        <GlobalKeys />
        <GlobalBottomBar />
      </TooltipProvider>,
    );
    expect(screen.queryByRole("button", { name: /^Search/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Create new/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Quick capture/ })).toBeNull();
    expect(screen.queryByRole("toolbar", { name: "Global actions" })).toBeNull();

    // Their keys still fire: ⌘K (palette), ⌘⇧K (Quick capture), ⌘N (new item).
    const fired: ShortcutId[] = [];
    const offs = (["palette", "capture", "new-item"] as const).map((id) =>
      onShortcut(id, () => fired.push(id)),
    );
    press({ metaKey: true, key: "k" });
    press({ metaKey: true, shiftKey: true, key: "K" });
    press({ metaKey: true, key: "n" });
    for (const off of offs) off();
    expect(fired).toEqual(["palette", "capture", "new-item"]);
  });

  it("a mode still takes the centre", async () => {
    const { setBottomBarMode, clearBottomBarMode } = await import("./bottom-bar-mode");
    const run = rs.fn();
    act(() =>
      setBottomBarMode({
        id: "test",
        label: "Triage",
        actions: [{ id: "a", label: "Archive", keyHint: "E", run }],
      }),
    );
    render(
      <TooltipProvider>
        <GlobalBottomBar />
      </TooltipProvider>,
    );
    screen.getByRole("toolbar", { name: "Triage" });
    act(() => clearBottomBarMode("test"));
    expect(screen.queryByRole("toolbar", { name: "Triage" })).toBeNull();
  });

  it("a mode's actions are divided by hairlines, never a middle dot", async () => {
    const { setBottomBarMode, clearBottomBarMode } = await import("./bottom-bar-mode");
    act(() =>
      setBottomBarMode({
        id: "dots",
        label: "Selection",
        actions: ["Done", "Today", "Later"].map((label) => ({ id: label, label, run: () => {} })),
      }),
    );
    render(
      <TooltipProvider>
        <GlobalBottomBar />
      </TooltipProvider>,
    );
    const row = screen.getByRole("toolbar", { name: "Selection" });
    expect(row.querySelectorAll('[data-slot="separator"]').length).toBe(2);
    expect(row.textContent).not.toContain("·");
    act(() => clearBottomBarMode("dots"));
  });

  it("toasts step under More ▾ while it's open, and come back over when it closes", async () => {
    const { setBottomBarMode, clearBottomBarMode } = await import("./bottom-bar-mode");
    act(() =>
      setBottomBarMode({
        id: "more",
        label: "Selection",
        actions: ["1", "2", "3", "4", "5", "6", "7"].map((label) => ({
          id: label,
          label: `Action ${label}`,
          run: () => {},
        })),
      }),
    );
    render(
      <TooltipProvider>
        <GlobalBottomBar />
        <Toaster />
      </TooltipProvider>,
    );
    await act(async () => {
      toast("Archived", { duration: Number.POSITIVE_INFINITY });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const toaster = () => document.querySelector<HTMLElement>("[data-sonner-toaster]");
    expect(toaster()?.style.zIndex).toBe("var(--z-toast)");

    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    await screen.findByRole("menuitem", { name: "Action 7" });
    expect(toaster()?.style.zIndex).toBe("var(--z-toast-under-bar)");

    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Action 7" }), { key: "Escape" });
    expect(screen.queryByRole("menuitem", { name: "Action 7" })).toBeNull();
    expect(toaster()?.style.zIndex).toBe("var(--z-toast)");

    await act(async () => {
      toast.dismiss();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => clearBottomBarMode("more"));
  });
});

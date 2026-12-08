// The bottom bar is what's going on (dock and island DI3.1, LC-3): Search and
// New moved to the top bar, Quick capture lost its button (DI3.3). Their keys
// keep working from anywhere.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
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

  it("a mode can keep its rarer actions under More even with room for six (Chat's Catch up, call 9)", async () => {
    const { setBottomBarMode, clearBottomBarMode } = await import("./bottom-bar-mode");
    act(() =>
      setBottomBarMode({
        id: "short",
        label: "Catch up",
        actions: ["Reply", "Done", "Later", "Open"].map((label) => ({
          id: label,
          label,
          run: () => {},
        })),
        // The rarer ones always under More ▾ (`more`, the field Mail v4 added).
        more: ["Task", "Go to conversation"].map((label) => ({ id: label, label, run: () => {} })),
      }),
    );
    render(
      <TooltipProvider>
        <GlobalBottomBar />
      </TooltipProvider>,
    );
    const row = screen.getByRole("toolbar", { name: "Catch up" });
    expect(row.querySelector('[data-mode-action="Task"]')).toBeNull();
    expect(row.querySelector('[data-mode-action="Open"]')).not.toBeNull();
    screen.getByRole("button", { name: /More/ });
    act(() => clearBottomBarMode("short"));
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
  describe("a mode too long for the centre (dock call 3)", () => {
    // jsdom has no layout: each action is 100 px, More 60, the hairline 1, Live
    // `liveWidth`, each side slot's content `sideWidth`, and the bar `barWidth`.
    let barWidth = 500;
    let sideWidth = 0;
    let liveWidth = 0;
    const observers: ((entries: unknown[]) => void)[] = [];
    const saved = {
      ro: globalThis.ResizeObserver,
      offset: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth"),
      client: Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth"),
      rect: Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect"),
    };

    beforeEach(() => {
      barWidth = 500;
      sideWidth = 0;
      liveWidth = 0;
      observers.length = 0;
      globalThis.ResizeObserver = class {
        constructor(callback: (entries: unknown[]) => void) {
          observers.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
        configurable: true,
        get(this: HTMLElement) {
          if (this.dataset.modeAction) return 100;
          if (this.dataset.modeMore !== undefined) return 60;
          if (this.dataset.slot === "separator") return 1;
          if (this.querySelector(":scope > [data-test-live]")) return liveWidth;
          return 0;
        },
      });
      Object.defineProperty(Element.prototype, "clientWidth", {
        configurable: true,
        get(this: Element) {
          return this.id === "bar" ? barWidth : 0;
        },
      });
      Object.defineProperty(Range.prototype, "getBoundingClientRect", {
        configurable: true,
        value: () => ({ width: sideWidth }),
      });
    });

    afterEach(async () => {
      const { clearBottomBarMode } = await import("./bottom-bar-mode");
      act(() => clearBottomBarMode("fit"));
      globalThis.ResizeObserver = saved.ro;
      for (const [proto, key, desc] of [
        [HTMLElement.prototype, "offsetWidth", saved.offset],
        [Element.prototype, "clientWidth", saved.client],
        [Range.prototype, "getBoundingClientRect", saved.rect],
      ] as const) {
        if (desc) Object.defineProperty(proto, key, desc);
        else delete (proto as unknown as Record<string, unknown>)[key];
      }
    });

    async function renderFitBar() {
      const { setBottomBarMode } = await import("./bottom-bar-mode");
      act(() =>
        setBottomBarMode({
          id: "fit",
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
          <div id="bar">
            <div>
              <span>left</span>
            </div>
            <GlobalBottomBar live={() => <span data-test-live="">live</span>} />
            <div>
              <span>right</span>
            </div>
          </div>
        </TooltipProvider>,
      );
      const row = screen.getByRole("toolbar", { name: "Selection" });
      return () => [...row.querySelectorAll("[data-mode-action]")].map((el) => el.textContent);
    }

    function resize() {
      // Radix's own observers (the menu's popper) iterate their entries.
      act(() => {
        for (const observer of observers) observer([]);
      });
    }

    it("moves the last actions under More, and a wider window brings them back", async () => {
      const inline = await renderFitBar();
      // 500 px: four actions, three hairlines and More (463); five would need 564.
      expect(inline()).toEqual(["Action 1", "Action 2", "Action 3", "Action 4"]);
      fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
      await screen.findByRole("menuitem", { name: "Action 5" });
      expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
        "Action 5",
        "Action 6",
        "Action 7",
      ]);
      fireEvent.keyDown(screen.getByRole("menuitem", { name: "Action 5" }), { key: "Escape" });

      // The window widens: back to the cap of six, the seventh still under More.
      barWidth = 2000;
      resize();
      expect(inline()).toHaveLength(6);
      screen.getByRole("button", { name: "More" });
    });

    it("counts what the side slots hold and the Live capsules beside it", async () => {
      // 800 px would hold six (665); less 2 × 50 of side slots and 200 of Live, 500 hold four.
      barWidth = 800;
      sideWidth = 50;
      liveWidth = 200;
      const inline = await renderFitBar();
      expect(inline()).toHaveLength(4);
      liveWidth = 0;
      resize();
      expect(inline()).toHaveLength(6);
    });

    it("hands focus to More when the focused action moves under it", async () => {
      barWidth = 2000;
      const inline = await renderFitBar();
      expect(inline()).toHaveLength(6);
      screen.getByRole("button", { name: "Action 6" }).focus();
      barWidth = 500;
      resize();
      expect(inline()).toHaveLength(4);
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "More" }));
    });

    it("a bar with no layout yet keeps the cap (unmeasured, not zero)", async () => {
      barWidth = 0;
      const inline = await renderFitBar();
      expect(inline()).toHaveLength(6);
    });
  });
});

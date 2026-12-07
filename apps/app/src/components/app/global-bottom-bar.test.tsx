// The bottom bar is what's going on (dock and island DI3.1, LC-3): Search and
// New moved to the top bar, Quick capture lost its button (DI3.3). Their keys
// keep working from anywhere.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render, screen } from "@testing-library/react";

import { onShortcut, type ShortcutId, useGlobalShortcuts } from "../../lib/shortcuts";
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
  it("a mode's row sets its keys apart by space, never a middle dot (no · in UI copy)", async () => {
    const { setBottomBarMode, clearBottomBarMode } = await import("./bottom-bar-mode");
    act(() =>
      setBottomBarMode({
        id: "test-dots",
        label: "Catch up",
        actions: [
          { id: "r", label: "Reply", keyHint: "R", run: () => {} },
          { id: "d", label: "Done", keyHint: "Space", run: () => {} },
          { id: "t", label: "Task", keyHint: "T", run: () => {} },
        ],
        note: "2 left",
        noteKey: "Esc",
      }),
    );
    render(
      <TooltipProvider>
        <GlobalBottomBar />
      </TooltipProvider>,
    );
    const bar = screen.getByRole("toolbar", { name: "Catch up" });
    expect(bar.textContent).not.toContain("·");
    expect(bar.textContent).toContain("2 left");
    expect([...bar.querySelectorAll("kbd")].map((k) => k.textContent)).toContain("Esc");
    act(() => clearBottomBarMode("test-dots"));
  });
});

// SN-13 (AC41, AC2): in Settings → Preferences → Top bar the modules can be reordered and
// Home stays first; the top bar, the ⌘ numbers and the bar's tabs follow the new order.
// jsdom can't drag (no layout): the handle's ↑ and ↓ run the same move, and the drag is
// checked live.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const workspace = rs.hoisted(() => ({
  modulePermissions: {
    notes: "edit",
    tasks: "edit",
    calendar: "edit",
    contacts: "edit",
    chat: "edit",
  } as Record<string, string>,
}));
rs.mock("../../../providers/workspace-provider", () => ({ useWorkspace: () => workspace }));

import {
  baseModulesNavItems,
  orderModuleNavItems,
} from "../../../components/app/app-chrome-constants";
import { barTabs } from "../../../components/app/bar/scope";
import { ModuleTabs } from "../../../components/app/module-tabs";
import { TooltipProvider } from "../../../components/ui/tooltip";
import { commandKeys } from "../../../lib/keymap/effective";
import { currentLayers, resetKeymapForTest } from "../../../lib/keymap/layers";
import { currentPreferences, updatePreferences } from "../../../lib/preferences";
import { TopBarGroup } from "./top-bar-group";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

beforeEach(() => {
  workspace.modulePermissions.calendar = "edit";
  act(() => {
    updatePreferences({ hiddenModules: [], moduleOrder: [] });
  });
});
afterEach(() => {
  cleanup();
  resetKeymapForTest();
});

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

function renderGroup() {
  return render(
    <TooltipProvider>
      <TopBarGroup />
    </TooltipProvider>,
  );
}

/** The Settings rows, top to bottom. */
const rowNames = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-slot="top-bar-module"]')).map(
    (row) => row.querySelector('[role="switch"]')?.getAttribute("aria-label") ?? "",
  );

const move = (label: string, key: "ArrowUp" | "ArrowDown") =>
  fireEvent.keyDown(screen.getByRole("button", { name: `Move ${label}` }), { key });

/** What the top bar draws with the order now (app-chrome passes ModuleTabs this list). */
function topBar() {
  return orderModuleNavItems(baseModulesNavItems, currentPreferences().moduleOrder);
}

describe("reorder modules, Home first", () => {
  it("moving a module changes the rows, the top bar's tabs and every number", async () => {
    renderGroup();
    expect(rowNames()).toEqual([
      "Show Home in the top bar",
      "Show Notes in the top bar",
      "Show Tasks in the top bar",
      "Show Calendar in the top bar",
      "Show Email in the top bar",
      "Show Contacts in the top bar",
      "Show Chat in the top bar",
    ]);

    // Notes down one: Tasks is 2, Notes 3.
    act(() => {
      move("Notes", "ArrowDown");
    });
    await settle();
    expect(currentPreferences().moduleOrder).toEqual([
      "tasks",
      "notes",
      "calendar",
      "email",
      "contacts",
      "chat",
    ]);
    expect(rowNames().slice(0, 3)).toEqual([
      "Show Home in the top bar",
      "Show Tasks in the top bar",
      "Show Notes in the top bar",
    ]);
    // The handle keeps focus after its row moved, and the new place is read out.
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move Notes");
    expect(document.querySelector('[data-slot="top-bar-announce"]')?.textContent).toBe(
      "Notes is now 3 of 7",
    );

    // The top bar's tabs, in the new order.
    const items = topBar();
    cleanup();
    render(
      <TooltipProvider>
        <ModuleTabs items={items} pathname="/" onNavigate={() => {}} />
      </TooltipProvider>,
    );
    const tabs = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-slot="module-tab"] [data-slot="module-tab-label"]',
      ),
    ).map((el) => el.textContent);
    expect(tabs).toEqual(["Home", "Tasks", "Notes", "Calendar", "Email", "Contacts", "Chat"]);

    // The ⌘ numbers: ModuleTabs hands the keymap this order, so Go to Notes is ⌘3.
    expect(currentLayers().modules).toEqual([
      "home",
      "tasks",
      "notes",
      "calendar",
      "email",
      "contacts",
      "chat",
    ]);
    expect(commandKeys("go.notes", currentLayers())).toEqual(["Mod+3"]);
    expect(commandKeys("go.tasks", currentLayers())).toEqual(["Mod+2"]);

    // The bar's tabs row: Home 1, Tasks 2, Notes 3.
    const row = barTabs(items, []).map((t) => `${t.n} ${t.id}`);
    expect(row.slice(0, 3)).toEqual(["1 home", "2 tasks", "3 notes"]);
  });

  it("Home can't move: it has no handle, and nothing moves above it", async () => {
    renderGroup();
    expect(screen.queryByRole("button", { name: "Move Home" })).toBeNull();
    act(() => {
      move("Notes", "ArrowUp");
    });
    await settle();
    expect(currentPreferences().moduleOrder).toEqual([]);
    expect(rowNames()[0]).toBe("Show Home in the top bar");
    // Chat is last: down does nothing either.
    act(() => {
      move("Chat", "ArrowDown");
    });
    await settle();
    expect(currentPreferences().moduleOrder).toEqual([]);
  });

  it("a hidden tab keeps its place and its number (AO-9)", async () => {
    act(() => {
      updatePreferences({ hiddenModules: ["calendar"] });
    });
    renderGroup();
    act(() => {
      move("Email", "ArrowUp");
    });
    await settle();
    expect(rowNames()).toContain("Show Calendar in the top bar");
    const order = topBar().map((item) => item.module ?? "home");
    expect(order).toEqual(["home", "notes", "tasks", "email", "calendar", "contacts", "chat"]);
    // Hidden Calendar is still ⌘5, and listed dimmed in the bar with that number.
    expect(barTabs(topBar(), ["calendar"]).find((t) => t.id === "calendar")).toMatchObject({
      n: 5,
      hidden: true,
    });
  });

  it("a module this workspace can't use keeps its place for the next one", async () => {
    workspace.modulePermissions.calendar = "none";
    renderGroup();
    expect(rowNames()).not.toContain("Show Calendar in the top bar");
    // Tasks down one, past Email: Calendar (not listed here) stays where it was.
    act(() => {
      move("Tasks", "ArrowDown");
    });
    await settle();
    expect(currentPreferences().moduleOrder).toEqual([
      "notes",
      "calendar",
      "email",
      "tasks",
      "contacts",
      "chat",
    ]);
  });
});

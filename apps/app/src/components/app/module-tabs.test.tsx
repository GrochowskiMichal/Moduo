// AC16 (T1, call 29a): right-click a tab → Hide tab hides it with an Undo
// toast; Edit tabs opens the list in Settings; Home can't be hidden; a hidden
// module offers "Show in top bar". The tab row is what the top bar renders
// (app-chrome.tsx passes it the permitted tabs), so it's tested on its own.
// jsdom doesn't move focus like a browser after a menu closes: the live check
// covers that.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const h = rs.hoisted(() => ({
  toast: rs.fn((..._args: unknown[]) => "toast-id"),
}));

rs.mock("sonner", () => ({ toast: Object.assign(h.toast, { dismiss: rs.fn() }) }));
const workspace = rs.hoisted(() => ({
  modulePermissions: {
    notes: "edit",
    tasks: "edit",
    calendar: "edit",
    contacts: "edit",
    chat: "edit",
  },
}));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => workspace }));

import { hasOpenIntent, resetFirstVisitForTests } from "../../features/first-visit/first-visit";
import { TopBarGroup } from "../../features/settings/sections/top-bar-group";
import {
  SETTINGS_OPEN_EVENT,
  type SettingsOpenDetail,
} from "../../features/settings/settings-events";
import { currentPreferences, sanitizePreferences, updatePreferences } from "../../lib/preferences";
import { TooltipProvider } from "../ui/tooltip";
import { baseModulesNavItems } from "./app-chrome-constants";
import { hideableModuleOf, ModuleTabs, TOP_BAR_SETTINGS_SUB } from "./module-tabs";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});

beforeEach(() => {
  h.toast.mockClear();
  act(() => {
    updatePreferences({ hiddenModules: [] });
  });
});
afterEach(cleanup);

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

function renderTabs(pathname = "/") {
  const navigate = rs.fn((_href: string) => {});
  const view = render(
    <TooltipProvider>
      <ModuleTabs items={baseModulesNavItems} pathname={pathname} onNavigate={navigate} />
    </TooltipProvider>,
  );
  return { ...view, navigate };
}

const tabNames = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-slot="module-tab"]')).map(
    (el) => el.querySelector('[data-slot="module-tab-label"]')?.textContent,
  );

const tab = (label: string) => {
  const found = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="module-tab"]')).find(
    (el) => el.querySelector('[data-slot="module-tab-label"]')?.textContent === label,
  );
  if (!found) throw new Error(`no ${label} tab`);
  return found;
};

async function pick(label: string, item: string) {
  fireEvent.contextMenu(tab(label));
  await settle();
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
  await settle();
}

describe("first visit: a tab is an on-purpose open (AO-10, AC17)", () => {
  afterEach(() => resetFirstVisitForTests());

  it("clicking a module's tab notes it before navigating", () => {
    const { navigate } = renderTabs();
    expect(hasOpenIntent("calendar")).toBe(false);
    fireEvent.click(tab("Calendar"));
    expect(hasOpenIntent("calendar")).toBe(true);
    expect(navigate).toHaveBeenCalledWith("/calendar");
  });

  it("Home's tab notes nothing", () => {
    renderTabs("/calendar");
    fireEvent.click(tab("Home"));
    for (const module of ["notes", "tasks", "calendar", "email", "contacts", "chat"] as const) {
      expect(hasOpenIntent(module)).toBe(false);
    }
  });
});

describe("hide a tab", () => {
  it("shows every tab at the start", () => {
    expect(sanitizePreferences({}).hiddenModules).toEqual([]);
    renderTabs();
    expect(tabNames()).toEqual(["Home", "Notes", "Tasks", "Calendar", "Email", "Contacts", "Chat"]);
  });

  it("offers Open in new window, Hide tab and Edit tabs on a module's tab", async () => {
    renderTabs();
    fireEvent.contextMenu(tab("Contacts"));
    await settle();
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Open in new window",
      "Hide tab",
      "Edit tabs",
    ]);
  });

  it("Hide tab hides the tab, with the Undo toast", async () => {
    renderTabs();
    await pick("Contacts", "Hide tab");

    expect(tabNames()).not.toContain("Contacts");
    expect(currentPreferences().hiddenModules).toEqual(["contacts"]);
    expect(h.toast).toHaveBeenCalledTimes(1);
    const [label, opts] = h.toast.mock.calls[0] as [
      string,
      { action: { label: unknown; onClick: () => void } },
    ];
    expect(label).toBe("Contacts is hidden. Open it from search or any link.");
    expect(opts.action.label).toBe("Undo");

    act(() => opts.action.onClick());
    expect(tabNames()).toContain("Contacts");
    expect(currentPreferences().hiddenModules).toEqual([]);
  });

  it("keeps a hidden tab's ⌘ number on the tabs after it", async () => {
    renderTabs();
    await pick("Notes", "Hide tab");
    // Tasks is still ⌘3, as it was with Notes showing.
    expect(tab("Tasks").getAttribute("aria-label")).toMatch(/3\)$/);
  });

  it("Home can't be hidden", async () => {
    renderTabs();
    fireEvent.contextMenu(tab("Home"));
    await settle();
    expect(screen.queryByRole("menuitem", { name: "Hide tab" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Edit tabs" })).toBeTruthy();
    // Nor through the preference: Home has no id to store.
    expect(
      sanitizePreferences({ hiddenModules: ["home", "notes", "notes", 3] }).hiddenModules,
    ).toEqual(["notes"]);
  });

  it("Edit tabs opens the list in Settings", async () => {
    const opened: SettingsOpenDetail[] = [];
    const onOpen = (event: Event) => opened.push((event as CustomEvent<SettingsOpenDetail>).detail);
    window.addEventListener(SETTINGS_OPEN_EVENT, onOpen);
    try {
      renderTabs();
      await pick("Tasks", "Edit tabs");
      expect(opened).toEqual([{ section: "preferences", sub: TOP_BAR_SETTINGS_SUB }]);
    } finally {
      window.removeEventListener(SETTINGS_OPEN_EVENT, onOpen);
    }
  });

  it("the last module besides Home can be hidden, and Home stays", async () => {
    act(() => {
      updatePreferences({ hiddenModules: ["notes", "tasks", "calendar", "email", "contacts"] });
    });
    renderTabs();
    await pick("Chat", "Hide tab");
    expect(tabNames()).toEqual(["Home"]);
  });

  it("a hidden module, when opened, offers Show in top bar", async () => {
    act(() => {
      updatePreferences({ hiddenModules: ["contacts"] });
    });
    renderTabs("/contacts");
    expect(tabNames()).not.toContain("Contacts");
    const show = screen.getByRole("button", { name: "Show in top bar" });

    fireEvent.click(show);
    expect(tabNames()).toContain("Contacts");
    expect(currentPreferences().hiddenModules).toEqual([]);
    expect(screen.queryByRole("button", { name: "Show in top bar" })).toBeNull();
  });

  it("can hide every tab but Home", () => {
    for (const item of baseModulesNavItems) {
      expect([item.label, hideableModuleOf(item) !== null]).toEqual([
        item.label,
        item.href !== "/",
      ]);
    }
  });

  it("offers nothing on a module that shows", () => {
    renderTabs("/contacts");
    expect(screen.queryByRole("button", { name: "Show in top bar" })).toBeNull();
  });

  it("the Settings list hides and shows a tab, and keeps Home on", () => {
    render(
      <TooltipProvider>
        <TopBarGroup />
      </TooltipProvider>,
    );
    const home = screen.getByRole("switch", { name: "Show Home in the top bar" });
    expect(home.getAttribute("aria-checked")).toBe("true");
    expect(home.hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("switch", { name: "Show Calendar in the top bar" }));
    expect(currentPreferences().hiddenModules).toEqual(["calendar"]);
    expect(
      screen
        .getByRole("switch", { name: "Show Calendar in the top bar" })
        .getAttribute("aria-checked"),
    ).toBe("false");

    fireEvent.click(screen.getByRole("switch", { name: "Show Calendar in the top bar" }));
    expect(currentPreferences().hiddenModules).toEqual([]);
    expect(document.querySelector(`[data-settings-sub="${TOP_BAR_SETTINGS_SUB}"]`)).toBeTruthy();
  });
});

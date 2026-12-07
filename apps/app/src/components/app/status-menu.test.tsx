// The status menu's saved statuses are private (CV-17): a list read for one
// person that comes back after an account switch on this tab is dropped.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

type Saved = {
  id: string;
  emoji: string | null;
  text: string | null;
  dnd: boolean;
  clearAfter: string;
  position: number;
};

const h = rs.hoisted(() => ({
  pending: [] as ((list: Saved[]) => void)[],
}));

rs.mock("sonner", () => ({ toast: rs.fn() }));
rs.mock("@/lib/statuses/live", () => ({}));
rs.mock("@/lib/statuses/store", () => ({
  usePeopleNow: () => ({ people: new Map(), loaded: true }),
  refreshPeopleNow: () => {},
}));
rs.mock("@/lib/statuses/api", () => ({
  listSavedStatuses: () =>
    new Promise<Saved[]>((resolve) => {
      h.pending.push(resolve);
    }),
  clearMyStatus: async () => {},
  forgetStatus: async () => {},
  saveStatus: async () => {},
  setMyStatus: async () => {},
}));

import { TooltipProvider } from "../ui/tooltip";
import { StatusMenu } from "./status-menu";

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

afterEach(() => {
  cleanup();
  h.pending.length = 0;
});

const saved = (id: string, text: string): Saved => ({
  id,
  emoji: null,
  text,
  dnd: false,
  clearAfter: "never",
  position: 0,
});

const menu = (userId: string) => (
  <TooltipProvider>
    <StatusMenu userId={userId} workspaceId="ws" profileInitial="A" onOpenSettings={() => {}} />
  </TooltipProvider>
);

const openMenu = () => {
  const trigger = document.querySelector('[data-slot="status-menu-trigger"]') as HTMLElement;
  fireEvent.click(trigger);
};

describe("status menu: saved statuses", () => {
  it("a list read for the person before an account switch is dropped", async () => {
    const view = render(menu("ana"));
    openMenu();
    expect(h.pending).toHaveLength(1);

    // Bo signs in on this tab while Ana's list is still on its way.
    view.rerender(menu("bo"));
    await act(async () => {
      h.pending[0]!([saved("a1", "Ana's secret status")]);
    });
    openMenu();
    expect(screen.queryByText("Ana's secret status")).toBeNull();

    // Bo's own list arrives and shows.
    expect(h.pending.length).toBeGreaterThanOrEqual(2);
    await act(async () => {
      h.pending.at(-1)!([saved("b1", "Bo's status")]);
    });
    expect(screen.getByText("Bo's status")).toBeTruthy();
    expect(screen.queryByText("Ana's secret status")).toBeNull();
  });
});

// Help moves into your menu (dock and island DI3.2, LC-3): a submenu above
// Settings with Docs, Keyboard shortcuts, What's in Tasks and Contact support.
// Report a bug has its own button in the top bar now.
describe("status menu: Help", () => {
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  it("Help is a submenu above Settings", async () => {
    render(
      <TooltipProvider>
        <StatusMenu
          userId="ana"
          workspaceId="ws"
          profileInitial="A"
          onOpenSettings={() => {}}
          onShowMeAround={() => {}}
        />
      </TooltipProvider>,
    );
    openMenu();
    const panel = document.querySelector('[data-slot="status-menu"]') as HTMLElement;
    const rows = Array.from(panel.querySelectorAll("button")).map((b) => b.textContent?.trim());
    const help = rows.indexOf("Help");
    expect(help).toBeGreaterThan(-1);
    expect(rows[help + 1]).toBe("Settings");

    const trigger = screen.getByRole("button", { name: "Help" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    fireEvent.keyDown(trigger, { key: "Enter" });
    await settle();
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Docs",
      "Keyboard shortcuts?",
      "What’s in Tasks",
      "Contact support",
    ]);
  });

  it("a press inside Help's submenu keeps your menu open; Escape closes only the submenu", async () => {
    render(menu("ana"));
    openMenu();
    fireEvent.keyDown(screen.getByRole("button", { name: "Help" }), { key: "Enter" });
    await settle();
    const docs = screen.getByRole("menuitem", { name: "Docs" });
    fireEvent.pointerDown(docs);
    await settle();
    expect(document.querySelector('[data-slot="status-menu"]')).not.toBeNull();
    fireEvent.keyDown(docs, { key: "Escape" });
    await settle();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.querySelector('[data-slot="status-menu"]')).not.toBeNull();
  });

  it("without Tasks access, Help leaves out What's in Tasks", async () => {
    render(menu("ana"));
    openMenu();
    fireEvent.keyDown(screen.getByRole("button", { name: "Help" }), { key: "Enter" });
    await settle();
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Docs",
      "Keyboard shortcuts?",
      "Contact support",
    ]);
  });
});

// The top bar's right group (dock and island DI3.1 to DI3.3, LC-3): New,
// Search, Report a bug, the bell, you. The live chips (sync, Focus,
// Soundspace) are capsules in the bottom bar now, and Help is in your menu.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

const h = rs.hoisted(() => ({ palette: rs.fn() }));

rs.mock("sonner", () => ({ toast: rs.fn() }));
rs.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: "/tasks" } }),
}));
// The bell and your menu have their own tests; here they only hold their place.
rs.mock("../notification-center", () => ({
  NotificationCenter: () => <button type="button" aria-label="Notifications" />,
}));
rs.mock("./status-menu", () => ({
  StatusMenu: () => <button type="button" aria-label="Your status and settings" />,
}));
rs.mock("./notice-deliveries", () => ({ NoticeDeliveries: () => null }));
rs.mock("./time-region-prompt", () => ({ TimeRegionPrompt: () => null }));
rs.mock("./global-command-palette", () => ({ dispatchOpenPalette: h.palette }));

import { TooltipProvider } from "../ui/tooltip";
import { useHideBottomBarTools } from "./bottom-bar-mode";
import { CREATE_NEW_EVENT } from "./create-events";
import { onSearchRequest } from "./search-events";
import { TopBarRight } from "./top-bar-right";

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
  h.palette.mockClear();
});

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

const HIDE_CREATE = ["create"] as const;
function HidesCreate() {
  useHideBottomBarTools(HIDE_CREATE);
  return null;
}

function renderGroup(extra?: ReactNode) {
  return render(
    <TooltipProvider>
      <div data-testid="right">
        <TopBarRight
          userId="u1"
          workspaceId="w1"
          profileInitial="MG"
          onOpenSettings={() => {}}
        />
      </div>
      {extra}
    </TooltipProvider>,
  );
}

const names = () =>
  Array.from(screen.getByTestId("right").querySelectorAll("button")).map(
    (b) => b.getAttribute("aria-label") ?? b.textContent ?? "",
  );

describe("top bar (AC6)", () => {
  it("right group order", () => {
    renderGroup();
    const order = names();
    expect(order).toHaveLength(5);
    expect(order[0]).toMatch(/^Create new/);
    expect(order[1]).toMatch(/^Search/);
    expect(order[2]).toBe("Report a bug");
    expect(order[3]).toBe("Notifications");
    expect(order[4]).toBe("Your status and settings");
    // No live chips and no Help button left in the top bar.
    for (const name of order) {
      expect(name).not.toMatch(/^(Help|Offline|Focus|Soundspace|Synced|Sync)/);
    }
  });

  it("New starts a new item in the current module", () => {
    renderGroup();
    const created = rs.fn();
    window.addEventListener(CREATE_NEW_EVENT, created);
    fireEvent.click(screen.getByRole("button", { name: /^Create new/ }));
    window.removeEventListener(CREATE_NEW_EVENT, created);
    expect(created).toHaveBeenCalledTimes(1);
  });

  it("Search opens the module's own search, else the palette", () => {
    renderGroup();
    fireEvent.click(screen.getByRole("button", { name: /^Search/ }));
    expect(h.palette).toHaveBeenCalledTimes(1);

    const claim = rs.fn(() => true);
    const off = onSearchRequest(claim);
    fireEvent.click(screen.getByRole("button", { name: /^Search/ }));
    off();
    expect(claim).toHaveBeenCalledTimes(1);
    expect(h.palette).toHaveBeenCalledTimes(1);
  });

  it("New hides while a page hides it (Mail on the web)", () => {
    const view = renderGroup(<HidesCreate />);
    expect(screen.queryByRole("button", { name: /^Create new/ })).toBeNull();
    screen.getByRole("button", { name: /^Search/ });
    view.unmount();
    renderGroup();
    screen.getByRole("button", { name: /^Create new/ });
  });

  it("Report a bug opens today's form directly", async () => {
    renderGroup();
    fireEvent.click(screen.getByRole("button", { name: "Report a bug" }));
    await settle();
    screen.getByRole("dialog", { name: "Report a bug" });
    screen.getByLabelText("What happened?");
  });
});

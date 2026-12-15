// The one bar's keys (SN-3, specs/search-and-new.md): ⌘K and ⌘N are verbs that open, switch
// and close it; numbers pick a tab; holding the number key shows the numbers after 350 ms; a
// tab's name then Tab scopes to it; keys typed before the line takes focus land in it.
// jsdom is neither a Mac nor the desktop app, so these read the browser's keys: Ctrl+K,
// ⌥N, Ctrl or ⌥ with a digit, and ⌥ held for the numbers.
import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const h = rs.hoisted(() => ({
  path: "/",
  hidden: [] as string[],
  prefs: { hiddenModules: [] as string[], keyHints: true },
  runtime: {
    spine: {
      searchAll: async () => [] as Array<Record<string, unknown>>,
      searchFilterChoices: async () => [],
      recents: async () => [] as Array<Record<string, unknown>>,
    },
    chat: { message: async () => ({ data: null, error: null }) },
  },
  perms: {
    notes: "edit",
    tasks: "edit",
    calendar: "edit",
    email: "edit",
    contacts: "edit",
    chat: "edit",
  } as Record<string, string>,
}));

rs.mock("@tanstack/react-router", () => ({
  useNavigate: () => () => {},
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: h.path } }),
}));
rs.mock("../../../providers/workspace-provider", () => ({
  useWorkspace: () => ({
    selectedWorkspaceId: "w1",
    selectedWorkspace: { id: "w1", taskKey: "MOD" },
    modulePermissions: h.perms,
    members: [],
  }),
}));
rs.mock("../../../providers/auth-provider", () => ({
  useAuth: () => ({ runtime: h.runtime, userId: "me" }),
}));
rs.mock("../../../lib/preferences", () => ({
  usePreferencesValue: () => h.prefs,
}));
rs.mock("../../../lib/sync/store", () => ({
  findWorkspaceStore: () => ({
    getSnapshot: () => ({
      bundle: { tasks: [], archivedTasks: [], buckets: [] },
      attachmentCounts: new Map(),
    }),
  }),
}));

// New's body is the Task body (its own tests, new-top.test.tsx): here a line that shows the
// type's placeholder and the shared words, with the tabs row under it.
rs.mock("./new/new-body", () => ({
  NewBody: (p: {
    scope: string;
    second: boolean;
    query: string;
    onQuery: (q: string) => void;
    tabsRow: React.ReactNode;
  }) => (
    <>
      <input
        role="combobox"
        aria-expanded={false}
        aria-controls="bar-new-mock"
        aria-label="New"
        placeholder={`New ${p.scope}${p.second ? " (second)" : ""}`}
        value={p.query}
        onChange={(e) => p.onQuery(e.target.value)}
      />
      {p.tabsRow}
    </>
  ),
}));

import { shortcutEvent } from "../../../lib/shortcuts";
import { baseModulesNavItems } from "../app-chrome-constants";
import { SearchNewBar } from "./bar";
import { dispatchOpenBar } from "./bar-events";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  h.path = "/";
  h.prefs = { hiddenModules: [], keyHints: true };
  localStorage.clear();
});
afterEach(() => {
  rs.useRealTimers();
  cleanup();
});

const line = () => screen.getByRole("combobox") as HTMLInputElement;
const tab = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });
const press = (init: KeyboardEventInit & { code?: string }) => fireEvent.keyDown(line(), init);

function mount() {
  render(<SearchNewBar navItems={baseModulesNavItems} />);
}

function openFind() {
  act(() => {
    window.dispatchEvent(new Event(shortcutEvent("palette")));
  });
}

describe("the hint line (SN-2's Show keyboard hints)", () => {
  it("shows the keys at the foot, and none with keyboard hints off", () => {
    mount();
    openFind();
    expect(document.querySelector('[data-slot="bar-hints"]')).not.toBeNull();
    cleanup();
    h.prefs = { hiddenModules: [], keyHints: false };
    mount();
    openFind();
    expect(document.querySelector('[data-slot="bar-hints"]')).toBeNull();
  });
});

describe("verbs open, switch, close", () => {
  it("⌘K opens Search here; ⌘N switches to New keeping the text; ⌘K again closes", () => {
    mount();
    expect(screen.queryByRole("combobox")).toBeNull();
    openFind();
    expect(line().placeholder).toBe("Search everything");
    fireEvent.change(line(), { target: { value: "plan" } });

    press({ key: "n", code: "KeyN", altKey: true });
    expect(line().placeholder).toBe("New home");
    expect(line().value).toBe("plan");
    expect(tab("Inbox").getAttribute("aria-checked")).toBe("true");

    press({ key: "k", code: "KeyK", ctrlKey: true });
    expect(line().placeholder).toBe("Search everything");
    expect(line().value).toBe("plan");

    press({ key: "k", code: "KeyK", ctrlKey: true });
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("opens on New from the top bar's New, scoped to the module you're in", () => {
    h.path = "/tasks";
    mount();
    act(() => dispatchOpenBar({ verb: "new" }));
    expect(tab("Task").getAttribute("aria-checked")).toBe("true");
  });

  it("the same number again picks the tab's second type, and again its first (AC2, 23 a)", () => {
    h.path = "/tasks";
    mount();
    act(() => dispatchOpenBar({ verb: "new" }));
    const n = String(baseModulesNavItems.findIndex((m) => m.module === "tasks") + 1);
    press({ key: n, code: `Digit${n}`, altKey: true });
    expect(line().placeholder).toBe("New tasks (second)");
    expect(tab("Project").getAttribute("aria-checked")).toBe("true");
    press({ key: n, code: `Digit${n}`, altKey: true });
    expect(tab("Task").getAttribute("aria-checked")).toBe("true");
    // Another tab, then back: its first type again.
    press({ key: "1", code: "Digit1", altKey: true });
    expect(tab("Inbox").getAttribute("aria-checked")).toBe("true");
  });

  it("⌥N that types a letter (ń on a Polish layout) stays in the line", () => {
    mount();
    openFind();
    press({ key: "ń", code: "KeyN", altKey: true });
    expect(line().placeholder).toBe("Search everything");
  });

  it("Esc closes, and the search is kept for ↑ next time", () => {
    mount();
    openFind();
    fireEvent.change(line(), { target: { value: "quarterly report" } });
    fireEvent.keyDown(line(), { key: "Escape" });
    expect(screen.queryByRole("combobox")).toBeNull();
    openFind();
    expect(line().value).toBe("");
    press({ key: "ArrowUp" });
    expect(line().value).toBe("quarterly report");
    press({ key: "ArrowDown" });
    expect(line().value).toBe("");
  });
});

describe("numbers pick modules, again picks the second type", () => {
  it("⌘3 scopes Search to Tasks, ⌘1 back to Everywhere; ⌥ numbers in the browser", () => {
    mount();
    openFind();
    expect(tab("Everywhere").getAttribute("aria-checked")).toBe("true");
    press({ key: "3", code: "Digit3", ctrlKey: true });
    expect(tab("Tasks").getAttribute("aria-checked")).toBe("true");
    expect(line().placeholder).toBe("Search tasks");
    press({ key: "1", code: "Digit1", altKey: true });
    expect(tab("Everywhere").getAttribute("aria-checked")).toBe("true");
  });

  it("opens scoped to the module you're in; a hidden module keeps its number, dimmed", () => {
    h.path = "/notes/abc";
    h.prefs = { hiddenModules: ["contacts"], keyHints: true };
    mount();
    openFind();
    expect(tab("Notes").getAttribute("aria-checked")).toBe("true");
    const contacts = tab("Contacts");
    expect(contacts.getAttribute("data-hidden")).toBe("true");
    expect(contacts.getAttribute("title")).toMatch(/^Hidden tab, keeps /);
  });

  it("Backspace on an empty line widens to Everywhere", () => {
    h.path = "/tasks";
    mount();
    openFind();
    expect(tab("Tasks").getAttribute("aria-checked")).toBe("true");
    press({ key: "Backspace" });
    expect(tab("Everywhere").getAttribute("aria-checked")).toBe("true");
  });
});

describe("focus", () => {
  it("Esc gives focus back to what opened the bar", async () => {
    mount();
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    openFind();
    expect(document.activeElement).toBe(line());
    fireEvent.keyDown(line(), { key: "Escape" });
    expect(screen.queryByRole("combobox")).toBeNull();
    // Radix hands focus back on the next tick.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

describe("hold shows numbers after 350 ms, name+Tab switches", () => {
  it("shows the numbers only after the hold key is held 350 ms, and hides them on release", () => {
    rs.useFakeTimers();
    mount();
    openFind();
    const numbers = () => screen.getByRole("radiogroup").querySelectorAll("kbd").length;
    fireEvent.keyDown(window, { key: "Alt" });
    act(() => {
      rs.advanceTimersByTime(349);
    });
    expect(numbers()).toBe(0);
    act(() => {
      rs.advanceTimersByTime(1);
    });
    expect(numbers()).toBeGreaterThan(0);
    fireEvent.keyUp(window, { key: "Alt" });
    expect(numbers()).toBe(0);

    fireEvent.keyDown(window, { key: "Alt" });
    act(() => {
      rs.advanceTimersByTime(400);
    });
    expect(numbers()).toBeGreaterThan(0);
    fireEvent.blur(window);
    expect(numbers()).toBe(0);
  });

  it("the key that opened the bar, still held, shows the numbers after 350 ms", () => {
    rs.useFakeTimers();
    mount();
    // ⌥ goes down, ⌥N is pressed (the bar opens on it), and ⌥ stays held.
    fireEvent.keyDown(window, { key: "Alt", altKey: true });
    fireEvent.keyDown(window, { key: "n", code: "KeyN", altKey: true });
    openFind();
    const numbers = () => screen.getByRole("radiogroup").querySelectorAll("kbd").length;
    act(() => {
      rs.advanceTimersByTime(349);
    });
    expect(numbers()).toBe(0);
    act(() => {
      rs.advanceTimersByTime(1);
    });
    expect(numbers()).toBeGreaterThan(0);
  });

  it("a tab's name then Tab scopes to it and clears the line", () => {
    mount();
    openFind();
    fireEvent.change(line(), { target: { value: "calendar" } });
    press({ key: "Tab" });
    expect(tab("Calendar").getAttribute("aria-checked")).toBe("true");
    expect(line().value).toBe("");
  });
});

describe("keys typed before mount land in the line", () => {
  it("keeps what you type between ⌘K and the line taking focus", () => {
    mount();
    act(() => {
      window.dispatchEvent(new Event(shortcutEvent("palette")));
      fireEvent.keyDown(document.body, { key: "h" });
      fireEvent.keyDown(document.body, { key: "i" });
    });
    expect(line().value).toBe("hi");
  });
});

// A result's actions in the bar (SN-5, spec §2.3, frame #find-actions; AC13, AC36 bar side):
// ↵ opens, ⌘↵ opens it in the right panel, Tab lists its actions with their keys from the one
// action list, ↵ runs one, Esc goes back to the results and a second Esc closes.
// jsdom is neither a Mac nor the desktop app: ⌘ reads as Ctrl here.
import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

type Row = Record<string, unknown>;

const h = rs.hoisted(() => ({
  path: "/tasks",
  rows: [] as Row[],
  completed: [] as Array<Record<string, unknown>>,
  prefs: { hiddenModules: [] as string[], keyHints: true },
  perms: {
    notes: "edit",
    tasks: "edit",
    calendar: "edit",
    contacts: "edit",
    chat: "edit",
  } as Record<string, string>,
  runtime: {
    spine: {
      searchAll: async () => [] as Row[],
      searchFilterChoices: async () => [],
      recents: async () => [] as Row[],
      recordPick: async () => {},
    },
    chat: { message: async () => ({ data: null, error: null }) },
  },
}));
h.runtime.spine.searchAll = async () => h.rows;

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
rs.mock("../../../features/spine/references/complete-task", () => ({
  completeReferencedTask: async (args: Record<string, unknown>) => {
    h.completed.push(args);
  },
}));

import { actionsForType, itemActionKeyLabel } from "../../../lib/actions/item-actions";
import { ENTITY_OPEN_EVENT } from "../../../lib/entity-open";
import { formatKey } from "../../../lib/keymap/format";
import { shortcutEvent } from "../../../lib/shortcuts";
import { baseModulesNavItems } from "../app-chrome-constants";
import { panelPeekNow, resetPanelPeekForTests } from "../panel-peek";
import { SearchNewBar } from "./bar";
import { rememberBarSearch } from "./find/history";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});

function hit(type: string, id: string, title: string): Row {
  return {
    entity_type: type,
    entity_id: id,
    title,
    context: null,
    snippet: null,
    icon: null,
    match: "title",
    rank: 0.75,
    updated_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    archived: false,
    score: 0.5,
    type_total: 1,
    top: false,
  };
}

const opened: unknown[] = [];
const onOpen = (e: Event) => opened.push((e as CustomEvent).detail);

beforeEach(() => {
  h.path = "/tasks";
  h.rows = [hit("task", "t1", "Send Acme the invoice"), hit("task", "t2", "Acme website")];
  h.completed = [];
  h.perms = { ...h.perms, tasks: "edit" };
  h.prefs = { hiddenModules: [], keyHints: true };
  opened.length = 0;
  resetPanelPeekForTests();
  localStorage.clear();
  window.addEventListener(ENTITY_OPEN_EVENT, onOpen);
});
afterEach(() => {
  window.removeEventListener(ENTITY_OPEN_EVENT, onOpen);
  rs.useRealTimers();
  cleanup();
});

const line = () => screen.getByRole("combobox") as HTMLInputElement;
const options = () => screen.queryAllByRole("option");
const highlighted = () =>
  options().find((o) => o.getAttribute("aria-selected") === "true")?.textContent ?? "";
const hints = () => document.querySelector('[data-slot="bar-hints"]')?.textContent ?? "";
const press = (init: KeyboardEventInit) => fireEvent.keyDown(line(), init);

async function search(query: string) {
  rs.useFakeTimers();
  render(<SearchNewBar navItems={baseModulesNavItems} />);
  act(() => {
    window.dispatchEvent(new Event(shortcutEvent("palette")));
  });
  fireEvent.change(line(), { target: { value: query } });
  await act(async () => {
    await rs.advanceTimersByTimeAsync(200);
  });
}

describe("a result's actions (Tab)", () => {
  it("Tab lists actions with keys, Esc returns", async () => {
    await search("acme");
    expect(highlighted()).toContain("Send Acme the invoice");
    expect(hints()).toContain("Tab");

    press({ key: "Tab" });
    expect(document.querySelector('[data-slot="bar-actions-head"]')?.textContent).toBe(
      "Send Acme the invoice",
    );
    const names = options().map((o) => o.getAttribute("aria-label"));
    expect(names).toEqual([
      "Open, ↵",
      `Open in the right panel, ${formatKey("Mod+Enter", false)}`,
      "Copy link",
      // The Tasks List's Space (SN-11 gave the list its key).
      "Mark done, Space",
    ]);
    // The names and keys are the action list's (AC36).
    const list = actionsForType("task");
    for (const o of options()) {
      const label = (o.getAttribute("aria-label") ?? "").split(", ")[0];
      const def = list.find((a) => a.label === label);
      expect(def).toBeTruthy();
      const key = def ? itemActionKeyLabel(def, false) : null;
      if (key) expect(o.textContent).toContain(key);
    }
    expect(highlighted()).toContain("Open");
    expect(hints()).toContain("Run");
    expect(hints()).toContain("Back to results");

    press({ key: "Escape" });
    expect(document.querySelector('[data-slot="bar-actions-head"]')).toBeNull();
    expect(highlighted()).toContain("Send Acme the invoice");
    expect(line()).toBeTruthy();

    press({ key: "Escape" });
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("typing goes back to the results", async () => {
    await search("acme");
    press({ key: "Tab" });
    expect(document.querySelector('[data-slot="bar-actions-head"]')).not.toBeNull();
    fireEvent.change(line(), { target: { value: "acme w" } });
    expect(document.querySelector('[data-slot="bar-actions-head"]')).toBeNull();
  });

  it("on an empty line ↑ and Backspace stay in the actions", async () => {
    const recents = h.runtime.spine.recents;
    h.runtime.spine.recents = async () => h.rows;
    rememberBarSearch("me", "an earlier search");
    try {
      await search("");
      expect(highlighted()).toContain("Send Acme the invoice");
      press({ key: "Tab" });
      expect(document.querySelector('[data-slot="bar-actions-head"]')).not.toBeNull();
      press({ key: "ArrowDown" });
      press({ key: "ArrowUp" });
      press({ key: "Backspace" });
      expect(line().value).toBe("");
      expect(document.querySelector('[data-slot="bar-actions-head"]')).not.toBeNull();
      expect(highlighted()).toContain("Open");
    } finally {
      h.runtime.spine.recents = recents;
    }
  });

  it("offers Mark done only to someone who may edit Tasks, and runs it", async () => {
    h.perms = { ...h.perms, tasks: "view" };
    await search("acme");
    press({ key: "Tab" });
    expect(
      options().some((o) => (o.getAttribute("aria-label") ?? "").startsWith("Mark done")),
    ).toBe(false);
    cleanup();

    h.perms = { ...h.perms, tasks: "edit" };
    await search("acme");
    press({ key: "Tab" });
    const done = options().find((o) => o.getAttribute("aria-label") === "Mark done, Space");
    expect(done).toBeTruthy();
    await act(async () => {
      fireEvent.click(done as HTMLElement);
      await rs.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(h.completed).toEqual([
      // The bar has closed, so the check-off says Done with Undo even for a lone task.
      expect.objectContaining({ workspaceId: "w1", taskId: "t1", done: true, sayLone: true }),
    ]);
  });
});

describe("⌘↵ opens in the right panel", () => {
  it("puts the result in this page's panel and closes the bar", async () => {
    await search("acme");
    press({ key: "Enter", ctrlKey: true });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(panelPeekNow()).toEqual({ module: "tasks", keys: ["peek:task:t1"] });
    expect(opened).toEqual([]);
  });

  it("opens it in full where the page has no right panel (Home)", async () => {
    h.path = "/";
    await search("acme");
    expect(hints()).not.toContain("Right panel");
    press({ key: "Enter", ctrlKey: true });
    expect(panelPeekNow()).toBeNull();
    expect(opened).toEqual([expect.objectContaining({ type: "task", id: "t1" })]);
  });

  it("leaves a chat message to its conversation, and says so in the hints", async () => {
    h.path = "/chat";
    h.rows = [hit("chat_message", "m1", "Acme call moved to Friday")];
    await search("acme");
    expect(highlighted()).toContain("Acme call moved to Friday");
    expect(hints()).toContain("Actions");
    expect(hints()).not.toContain("Right panel");
    press({ key: "Tab" });
    const names = options().map((o) => o.getAttribute("aria-label"));
    expect(names).not.toContain(`Open in the right panel, ${formatKey("Mod+Enter", false)}`);
    press({ key: "Escape" });
    press({ key: "Enter", ctrlKey: true });
    expect(panelPeekNow()).toBeNull();
  });

  it("↵ still opens it on its page", async () => {
    await search("acme");
    press({ key: "Enter" });
    expect(opened).toEqual([expect.objectContaining({ type: "task", id: "t1" })]);
    expect(panelPeekNow()).toBeNull();
  });
});

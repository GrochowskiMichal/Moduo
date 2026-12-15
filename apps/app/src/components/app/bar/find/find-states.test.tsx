// The bar's Search when the server is slow, down or out of reach (SN-3, frames #find-loading,
// #find-error, #find-offline), and late results that must not move the row under the cursor
// (AC17): one quiet line each, what's already found stays.
import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";

type Row = Record<string, unknown>;

const h = rs.hoisted(() => ({
  path: "/",
  navigated: [] as unknown[],
  tasks: [] as Array<Record<string, unknown>>,
  answer: (_q: string): Promise<Row[]> => Promise.resolve([]),
  calls: 0,
  sent: [] as Array<{ query: string; types?: string[]; filters?: unknown }>,
  choices: [] as Array<Record<string, string | null>> | null,
  picks: [] as Array<Record<string, string>>,
  engineMail: null as { rows: Row[] | null; searching: boolean } | null,
  engineWatchers: new Set<() => void>(),
  engineHook: (): { rows: Row[] | null; searching: boolean } | null => null,
  prefs: { hiddenModules: [] as string[] },
  perms: {
    notes: "edit",
    tasks: "edit",
    calendar: "edit",
    email: "edit",
    contacts: "edit",
    chat: "edit",
  } as Record<string, string>,
  runtime: {
    spine: {
      searchAll: async (_c: { query: string; types?: string[]; filters?: unknown }) => [] as Row[],
      searchFilterChoices: async (_c: { module: string }) =>
        [] as Array<Record<string, string | null>> | null,
      recents: async () => [] as Row[],
      recordPick: async (_p: Record<string, string>) => {},
    },
    chat: { message: async () => ({ data: null, error: null }) },
  },
}));
h.runtime.spine.recordPick = async (p: Record<string, string>) => {
  h.picks.push(p);
};
h.runtime.spine.searchAll = (c: { query: string; types?: string[]; filters?: unknown }) => {
  h.calls += 1;
  h.sent.push(c);
  return h.answer(c.query);
};
h.runtime.spine.searchFilterChoices = async () => h.choices;

rs.mock("@tanstack/react-router", () => ({
  useNavigate: () => (to: unknown) => {
    h.navigated.push(to);
  },
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: h.path } }),
}));
rs.mock("../../../../providers/workspace-provider", () => ({
  useWorkspace: () => ({
    selectedWorkspaceId: "w1",
    selectedWorkspace: { id: "w1", taskKey: "MOD" },
    modulePermissions: h.perms,
    members: [],
  }),
}));
rs.mock("../../../../providers/auth-provider", () => ({
  useAuth: () => ({ runtime: h.runtime, userId: "me" }),
}));
rs.mock("../../../../lib/preferences", () => ({
  usePreferencesValue: () => h.prefs,
}));
rs.mock("../../../../lib/sync/store", () => ({
  findWorkspaceStore: () => ({
    getSnapshot: () => ({
      bundle: { tasks: h.tasks, archivedTasks: [], buckets: [] },
      attachmentCounts: new Map(),
    }),
  }),
}));
// This computer's Mail, answering whenever the test says (as the engine's own state does).
rs.mock("../../../../features/email/hooks/use-palette-engine-mail", () => ({
  usePaletteEngineMail: () => h.engineHook(),
}));

import { shortcutEvent } from "../../../../lib/shortcuts";
import { baseModulesNavItems } from "../../app-chrome-constants";
import { dispatchOpenPalette } from "../../global-command-palette";
import { SearchNewBar } from "../bar";
import { BUSY_MS } from "./use-find";

h.engineHook = () =>
  useSyncExternalStore(
    (w) => {
      h.engineWatchers.add(w);
      return () => {
        h.engineWatchers.delete(w);
      };
    },
    () => h.engineMail,
  );

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});

let online = true;
const realRecents = h.runtime.spine.recents;
beforeEach(() => {
  h.runtime.spine.recents = realRecents;
  h.path = "/";
  h.answer = () => Promise.resolve([]);
  h.calls = 0;
  h.sent = [];
  h.choices = [];
  h.picks = [];
  h.engineMail = null;
  h.navigated = [];
  h.tasks = [{ id: "t99", number: 99, title: "Fix the login" }];
  online = true;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  localStorage.clear();
});
afterEach(() => {
  rs.useRealTimers();
  cleanup();
});

function hit(type: string, id: string, title: string, extra: Row = {}): Row {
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
    ...extra,
  };
}

const line = () => screen.getByRole("combobox") as HTMLInputElement;
const options = () => screen.queryAllByRole("option").map((o) => o.textContent ?? "");

async function settle(ms = 0) {
  await act(async () => {
    await rs.advanceTimersByTimeAsync(ms);
  });
}

async function search(query: string) {
  render(<SearchNewBar navItems={baseModulesNavItems} />);
  act(() => {
    window.dispatchEvent(new Event(shortcutEvent("palette")));
  });
  fireEvent.change(line(), { target: { value: query } });
}

describe("slow, error, offline lines; no reorder under the cursor", () => {
  it("says it's still searching only after 800 ms, keeping what's found so far", async () => {
    rs.useFakeTimers();
    h.answer = () => new Promise(() => {});
    await search("budget");
    await settle(150 + BUSY_MS - 1);
    expect(screen.queryByText(/Still searching the server/)).toBeNull();
    await settle(1);
    expect(screen.getByText("Still searching the server. Results so far:")).toBeTruthy();
  });

  it("a failed search says it couldn't reach the server, keeps Recent, and Retry asks again", async () => {
    rs.useFakeTimers();
    h.answer = () => Promise.reject(new Error("502"));
    h.runtime.spine.recents = async () => [
      { ...hit("note", "r1", "Budget review notes"), last_opened_at: new Date().toISOString() },
    ];
    await search("budget");
    await settle(200);
    expect(options().some((t) => t.includes("Budget review notes"))).toBe(true);
    expect(
      screen.getByText(
        "Search couldn't reach the server. Showing Recent and what's on this device.",
      ),
    ).toBeTruthy();
    const before = h.calls;
    h.answer = () => Promise.resolve([hit("note", "n1", "Budget 2027")]);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await settle(200);
    expect(h.calls).toBe(before + 1);
    expect(screen.queryByText(/couldn't reach the server/)).toBeNull();
    expect(options().some((t) => t.includes("Budget 2027"))).toBe(true);
  });

  it("offline, it says so once and keeps what's on this device", async () => {
    rs.useFakeTimers();
    online = false;
    await search("budget");
    await settle(200);
    expect(screen.getByText("Offline. Showing what's on this device.")).toBeTruthy();
    expect(h.calls).toBe(0);
  });

  it("nothing in this module shows the first three from everywhere", async () => {
    rs.useFakeTimers();
    h.path = "/tasks";
    let n = 0;
    h.answer = () => {
      n += 1;
      return Promise.resolve(n === 1 ? [] : [hit("note", "n1", "Budget notes")]);
    };
    await search("budget");
    await settle(200);
    expect(screen.getByText("No matches in Tasks for “budget”")).toBeTruthy();
    expect(options().some((t) => t.includes("Budget notes"))).toBe(true);
  });

  it("a Notes chip narrows on the server, and never widens to everywhere (SN-15)", async () => {
    rs.useFakeTimers();
    h.path = "/notes";
    h.choices = [{ filter: "folder", value: "f1", label: "Clients", detail: null }];
    h.answer = () => Promise.resolve([]);
    await search("budget");
    await settle(200);
    // Unfiltered and empty: the first three from everywhere, as before.
    expect(h.sent.map((c) => c.filters ?? null)).toEqual([null, null]);
    const chip = screen.getByRole("button", { name: "Folder" });
    fireEvent.pointerDown(chip, { button: 0, ctrlKey: false });
    await settle(0);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Clients" }));
    await settle(200);
    expect(screen.getByRole("button", { name: "Folder: Clients" })).toBeTruthy();
    const last = h.sent.slice(2);
    expect(last).toHaveLength(1);
    expect(last[0]?.filters).toEqual({ notes: { folder: "f1" } });
    expect(last[0]?.types).toEqual(["note"]);
  });

  it("Contacts' Status offers No status only when someone has none; an older database shows no server chips", async () => {
    rs.useFakeTimers();
    h.path = "/contacts";
    h.choices = [
      { filter: "status", value: "", label: "", detail: null },
      { filter: "status", value: "lead", label: "lead", detail: null },
    ];
    await search("quokka");
    await settle(200);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Status" }), {
      button: 0,
      ctrlKey: false,
    });
    await settle(0);
    expect(screen.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([
      "Lead",
      "No status",
    ]);
    cleanup();

    h.choices = null;
    h.path = "/notes";
    await search("budget");
    await settle(200);
    expect(screen.queryByRole("button", { name: "Folder" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edited" })).toBeNull();
  });

  it("Mail found on this computer later goes below the row you moved to", async () => {
    rs.useFakeTimers();
    h.path = "/email";
    const t = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
    h.answer = () =>
      Promise.resolve([
        hit("email_thread", "m1", "Invoice March", { updated_at: t(1) }),
        hit("email_thread", "m2", "Invoice April", { updated_at: t(2) }),
      ]);
    h.engineMail = { rows: null, searching: true };
    await search("invoice");
    await settle(200);
    expect(options().slice(0, 2)).toEqual([
      expect.stringContaining("Invoice March"),
      expect.stringContaining("Invoice April"),
    ]);
    // Move the highlight to the second row.
    fireEvent.keyDown(line(), { key: "ArrowDown" });
    const selected = () =>
      screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true")
        ?.textContent;
    expect(selected()).toContain("Invoice April");

    // This computer's Mail answers with a newer thread.
    act(() => {
      h.engineMail = {
        rows: [hit("email_thread", "m0", "Invoice May", { updated_at: t(0.5) })],
        searching: false,
      };
      for (const w of h.engineWatchers) w();
    });
    const order = options();
    expect(order[0]).toContain("Invoice March");
    expect(order[1]).toContain("Invoice April");
    expect(order[2]).toContain("Invoice May");
    expect(selected()).toContain("Invoice April");
  });

  it("never says there's nothing while the module's search is still on its way", async () => {
    rs.useFakeTimers();
    h.path = "/tasks";
    h.answer = () => new Promise(() => {});
    await search("budget");
    await settle(400);
    expect(screen.queryByText(/No matches in Tasks/)).toBeNull();
  });

  it("everywhere, a late Mail group never pushes in above the row you moved to", async () => {
    rs.useFakeTimers();
    h.answer = () =>
      Promise.resolve([
        hit("note", "n1", "Invoice notes", { top: true, score: 0.9 }),
        hit("contact", "c1", "Invoice Ltd"),
      ]);
    h.engineMail = { rows: null, searching: true };
    await search("invoice");
    await settle(200);
    fireEvent.keyDown(line(), { key: "ArrowDown" });
    const selected = () =>
      screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true")
        ?.textContent;
    expect(selected()).toContain("Invoice Ltd");

    act(() => {
      h.engineMail = { rows: [hit("email_thread", "m0", "Invoice May")], searching: false };
      for (const w of h.engineWatchers) w();
    });
    const order = options();
    expect(order[0]).toContain("Invoice notes");
    expect(order[1]).toContain("Invoice Ltd");
    expect(order[2]).toContain("Invoice May");
    expect(selected()).toContain("Invoice Ltd");
    fireEvent.keyDown(line(), { key: "ArrowDown" });
    expect(selected()).toContain("Invoice May");
  });

  it("a number works with focus on a filter chip, never reaching the app behind", async () => {
    rs.useFakeTimers();
    h.path = "/tasks";
    h.answer = () => Promise.resolve([hit("task", "t1", "Budget task")]);
    await search("budget");
    await settle(200);
    const chip = screen.getByRole("button", { name: /^Status/ });
    chip.focus();
    const ev = new KeyboardEvent("keydown", {
      key: "2",
      code: "Digit2",
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      chip.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);
    expect(screen.getByRole("radio", { name: /^Notes/ }).getAttribute("aria-checked")).toBe("true");
  });
});

// The palette's search cases, on the bar (GS-3, MOD-144, MR-13, CF-9): the same search,
// laid out by the grammar.
describe("today's ⌘K search, in the bar", () => {
  it("everywhere: the Top result, then a group per module in tab order with its number", async () => {
    rs.useFakeTimers();
    h.answer = () =>
      Promise.resolve([
        hit("note", "n1", "Budget plan", { top: true, score: 0.9, type_total: 2 }),
        ...[1, 2, 3, 4].map((i) => hit("task", `t${i}`, `Budget task ${i}`, { type_total: 12 })),
        hit("note", "n2", "Budget notes", { type_total: 2 }),
      ]);
    await search("budget");
    await settle(200);
    const headings = [...document.querySelectorAll("[cmdk-group-heading]")].map(
      (el) => el.textContent ?? "",
    );
    expect(headings[0]).toBe("Top result");
    expect(headings[1]).toMatch(/^Notes/);
    expect(headings[2]).toMatch(/^Tasks/);
    expect(options().filter((t) => t.includes("Budget task"))).toHaveLength(3);
    fireEvent.click(screen.getByRole("option", { name: /Show all 12/ }));
    expect(screen.getByRole("radio", { name: /^Tasks/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("a task's ID finds it first, with its ID, before the server answers", async () => {
    rs.useFakeTimers();
    h.answer = () => new Promise(() => {});
    await search("MOD-99");
    const first = screen.getAllByRole("option")[0];
    expect(first?.textContent).toContain("Fix the login");
    expect(first?.textContent).toContain("MOD-99");
  });

  it("Mail's / opens it on Email with Mail's filters; a filter writes its operator", async () => {
    render(<SearchNewBar navItems={baseModulesNavItems} />);
    act(() => dispatchOpenPalette({ chip: "email" }));
    expect(screen.getByRole("radio", { name: /^Email/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.change(line(), { target: { value: "invoice" } });
    fireEvent.click(screen.getByRole("button", { name: "Has attachment" }));
    expect(line().value).toBe("invoice has:attachment");
  });

  it("opening a result after typing teaches Search that pick (SN-12)", async () => {
    rs.useFakeTimers();
    h.answer = () => Promise.resolve([hit("note", "n1", "Budget plan", { top: true })]);
    await search("budget");
    await settle(200);
    fireEvent.click(screen.getAllByRole("option", { name: /Budget plan/ })[0]!);
    expect(h.picks).toEqual([{ workspaceId: "w1", query: "budget", type: "note", id: "n1" }]);
  });

  it("See all in Chat opens Chat's search on the same words", async () => {
    rs.useFakeTimers();
    h.path = "/chat";
    h.answer = () => Promise.resolve([hit("chat_message", "c1", "budget is late")]);
    await search("budget");
    await settle(200);
    fireEvent.click(screen.getByRole("option", { name: /See all in Chat/ }));
    expect(h.navigated).toEqual([{ to: "/chat", search: { view: "search", q: "budget" } }]);
  });
});

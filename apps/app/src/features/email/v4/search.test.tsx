// MV4-8: Mail v4's own search on the page (specs/mail-v4.md §10, §12; AC54, AC55,
// AC72): `/` and the bar's Search open it in the list header; the query reads as drawn
// with chips; suggestions as you type; every state (results, empty, streaming,
// offline, 2,000 by month); Save as search; the Files filter's file rows; Esc gives
// back the place and the selection you came from; ⌘A takes only the results.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";

import { requestModuleSearch } from "@/components/app/search-events";
import { SearchButton } from "@/components/app/top-bar-right";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import { getRuntime } from "@/lib/runtime";
import { applyTimeRegion, EMPTY_TIME_REGION, resetTimeRegionForTests } from "@/lib/time-region";

import { resetAddedSearchesForTest } from "../hooks/use-saved-searches";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { SignedIn, TEST_PERSON } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";

const wait = (ms: number) => act(async () => await new Promise((r) => setTimeout(r, ms)));
const settle = async () => {
  for (let i = 0; i < 10; i++) await wait(0);
};
/** Past the field's debounce and the engine's answer. */
const searched = async () => {
  await wait(200);
  await settle();
};

function press(key: string, init: KeyboardEventInit = {}) {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key === "/" ? "Slash" : key;
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }),
    );
  });
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
  resetGroupedSendersForTest();
  resetSearchTabsForTest();
  resetAddedSearchesForTest();
  // The frames' clock: a Monday-first week, "17–23 Nov".
  applyTimeRegion({ ...EMPTY_TIME_REGION, dateOrder: "day_month", weekStart: 1 }, null);
});
afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
  window.localStorage.clear();
  resetTimeRegionForTests();
});

async function mount(opts: { v4?: boolean; extra?: string[] } = {}) {
  const scenario = ["v4", ...(opts.extra ?? [])] as MailFixtureScenario[];
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  const compose = createFakeCompose({ now: () => V4_NOW_MS, scenario: scenario as never });
  render(
    <SignedIn>
      <TooltipProvider>
        <HotkeyScope scope="email">
          <MailPage store={store} compose={compose} now={() => V4_NOW_MS} v4={opts.v4 ?? true} />
          <nav aria-label="Top bar">
            <SearchButton />
          </nav>
          <Toaster />
        </HotkeyScope>
      </TooltipProvider>
    </SignedIn>,
  );
  await settle();
  return { store, engine };
}

const field = () => screen.getByRole("combobox", { name: "Search mail" });
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-mail-row]")];
const cursorRow = () => document.querySelector<HTMLElement>('[data-mail-row][data-cursor="true"]');

/** Opens the search with the bar's Search, types `text` and presses ↵ to run it. */
async function search(text: string, opts: { enter?: boolean } = {}) {
  if (!screen.queryByRole("combobox", { name: "Search mail" })) {
    act(() => void requestModuleSearch());
    await settle();
  }
  fireEvent.change(field(), { target: { value: text } });
  if (opts.enter !== false) fireEvent.keyDown(field(), { key: "Enter" });
  await searched();
}

describe("Mail's search (flag on)", () => {
  it("/ opens it in the list header and the bar shows Search as on", async () => {
    await mount();
    press("/");
    await settle();
    expect(document.activeElement).toBe(field());
    const bar = screen.getByRole("navigation", { name: "Top bar" });
    expect(
      within(bar)
        .getByRole("button", { name: /^Search/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByRole("button", { name: /^Close/ })).toBeTruthy();
  });

  it("runs the frame's query: four results, from: as text and its filters as chips", async () => {
    await mount();
    await search("from:ana has:pdf last month");
    expect(screen.getByText("4 results from all accounts on this computer")).toBeTruthy();
    expect(rows().map((r) => r.getAttribute("data-thread-id"))).toEqual([
      "v4:q1",
      "v4:q2",
      "v4:q3",
      "v4:q4",
    ]);
    expect(cursorRow()?.getAttribute("data-thread-id")).toBe("v4:q1");
    const chips = [...document.querySelectorAll("[data-search-chip]")].map((c) => c.textContent);
    expect(chips).toEqual(["has:pdf", "last month (1–31 Oct)"]);
    expect(screen.getByRole("button", { name: /Search mail: from:ana/ }).textContent).toContain(
      "from:ana",
    );
    expect(screen.getByRole("button", { name: /Save as search/ })).toBeTruthy();
  });

  it("suggests dates with their ranges, filters and recent searches; arrows and ↵ pick", async () => {
    await mount();
    window.localStorage.setItem(
      `moduo:mail:recent-searches:${TEST_PERSON}`,
      JSON.stringify(["from:sam rebrand"]),
    );
    await search("from:ana last", { enter: false });
    const listbox = screen.getByRole("listbox", { name: "Suggestions" });
    const list = { textContent: (listbox.textContent ?? "").replace(/\u00a0/g, " ") };
    expect(list.textContent).toContain("last week17–23 Nov");
    expect(list.textContent).toContain("last month1–31 Oct");
    expect(list.textContent).toContain("has:pdf, has:image, has:attachment");
    expect(list.textContent).toContain("in:set-aside, in:snoozed, in:sent");
    expect(list.textContent).toContain("from:sam rebrand");
    // "last" starts "last week": highlighted; ↓ moves to last month, ↵ takes it.
    const active = () => document.getElementById(field().getAttribute("aria-activedescendant")!);
    expect(active()?.textContent).toBe("last week");
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(active()?.textContent).toBe("last month");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect((field() as HTMLInputElement).value).toBe("from:ana last month ");
  });

  it("finds nothing: says so and offers broader searches that run (D12)", async () => {
    await mount();
    await search("harbor crops");
    expect(screen.getByText("No results for “harbor crops”")).toBeTruthy();
    expect(screen.getByText("Try one of these:")).toBeTruthy();
    // Only moves that can find more than nothing: never a date or a file filter added.
    const alts = ["harbour crops", "crops", "harbor"];
    for (const a of alts) screen.getByRole("button", { name: a });
    expect(screen.queryByRole("button", { name: /Save as search/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "harbour crops" }));
    await searched();
    expect(rows().map((r) => r.getAttribute("data-thread-id"))).toContain("v4:t1");
  });

  it('streams: "Searching… 2 so far" with rows still coming', async () => {
    await mount({ extra: ["searchLoading"] });
    await search("from:ana has:pdf last month");
    expect(screen.getByText("Searching… 2 so far")).toBeTruthy();
    expect(rows()).toHaveLength(2);
    expect(document.querySelector("[data-mail-skeleton]")).toBeTruthy();
  });

  it("offline: searches what's on this computer and names the partial history", async () => {
    await mount({ extra: ["offline"] });
    await search("from:ana has:pdf last month");
    // As 2a:search-offline draws it: only Home keeps part of its history here.
    expect(
      screen.getByText(
        "Offline. Searching what's on this computer. Mail older than 90 days on Home isn't here yet.",
      ),
    ).toBeTruthy();
    expect(rows()).toHaveLength(4);
  });

  it("2,000 results: newest first, by month with counts; Narrow with a date offers dates", async () => {
    await mount({ extra: ["searchLong"] });
    await search("invoice");
    expect(screen.getByText("2,000 results, newest first")).toBeTruthy();
    // The months' headers are in the (virtual) list: search-model.test.ts counts them.
    fireEvent.click(screen.getByRole("button", { name: "Narrow with a date" }));
    await settle();
    expect((field() as HTMLInputElement).value).toBe("invoice ");
    const active = document.getElementById(field().getAttribute("aria-activedescendant")!);
    expect(active?.textContent).toBe("last week");
  });

  it("Save as search adds it to the left panel's Saved searches at once", async () => {
    // The save lands (a stand-in for Settings): this test used to pass only because
    // its real write to prod was still on the wire when it looked.
    const email = getRuntime()!.email;
    const upsert = rs.spyOn(email, "upsertSetting").mockImplementation(async (input) => ({
      id: input.id,
      kind: input.kind,
      position: input.position ?? 0,
      value: input.value,
      updatedAt: "2026-12-13T00:00:00Z",
      deletedAt: null,
    }));
    const list = rs.spyOn(email, "listSettings").mockResolvedValue([]);
    await mount();
    await search("from:ana has:pdf last month");
    fireEvent.click(screen.getByRole("button", { name: /Save as search/ }));
    await settle();
    const saved = screen.getByRole("region", { name: "Saved searches" });
    expect(within(saved).getByText("from:ana has:pdf last month")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Save as search/ })).toBeNull();
    expect(upsert).toHaveBeenCalledTimes(1);
    upsert.mockRestore();
    list.mockRestore();
  });

  it("Files lists the files themselves; Space previews, ↵ opens its conversation", async () => {
    await mount({ extra: ["searchFiles"] });
    act(() => void requestModuleSearch());
    await settle();
    fireEvent.click(screen.getByText("Files"));
    await searched();
    expect(screen.getByText("86 files")).toBeTruthy();
    expect(screen.getByText("Space previews the selected file")).toBeTruthy();
    const files = [...document.querySelectorAll<HTMLElement>("[data-file-row]")];
    expect(files).toHaveLength(86);
    expect(files[0]!.textContent).toContain("Invoice-2026-114.pdf");
    expect(files[0]!.textContent).toContain("Marco Bellini, 240 KB");
    press(" ");
    await settle();
    expect(screen.getByRole("dialog").textContent).toContain("Invoice-2026-114.pdf");
    press("Escape");
    await settle();
    press("Enter");
    await settle();
    expect(document.querySelector("[data-reader-v4]")).toBeTruthy();
  });

  it("an empty field leaves the place's list as it was (Cards)", async () => {
    const { store } = await mount();
    act(() => store.setState((st) => ({ behavior: { ...st.behavior, inbox: "cards" } })));
    await settle();
    expect(document.querySelectorAll("[data-card]").length).toBeGreaterThan(0);
    press("/");
    await settle();
    expect(document.activeElement).toBe(field());
    expect(document.querySelectorAll("[data-card]").length).toBeGreaterThan(0);
  });

  it("a file's conversation, once opened, takes the keys (e is Done on it)", async () => {
    const { engine } = await mount({ extra: ["searchFiles"] });
    const applied: string[][] = [];
    const apply = engine.applyOp.bind(engine);
    engine.applyOp = (input) => {
      applied.push(input.threadIds);
      return apply(input);
    };
    act(() => void requestModuleSearch());
    await settle();
    fireEvent.click(screen.getByText("Files"));
    await searched();
    press("e");
    await settle();
    expect(applied).toEqual([]);
    press("Enter");
    await settle();
    press("e");
    await settle();
    expect(applied).toEqual([["v4:t5"]]);
  });

  it("Esc gives back the place and the selection you came from", async () => {
    await mount();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t3"]')!);
    await settle();
    press("Escape");
    await settle();
    expect(cursorRow()?.getAttribute("data-thread-id")).toBe("v4:t3");
    await search("from:ana has:pdf last month");
    expect(cursorRow()?.getAttribute("data-thread-id")).toBe("v4:q1");
    press("Escape");
    await settle();
    expect(screen.queryByRole("button", { name: /^Close/ })).toBeNull();
    expect(cursorRow()?.getAttribute("data-thread-id")).toBe("v4:t3");
    const bar = screen.getByRole("navigation", { name: "Top bar" });
    expect(
      within(bar)
        .getByRole("button", { name: /^Search/ })
        .getAttribute("aria-pressed"),
    ).toBe(null);
  });

  it("⌘A in search picks the results only", async () => {
    await mount();
    await search("from:ana has:pdf last month");
    press("a", { ctrlKey: true });
    await settle();
    expect(document.querySelectorAll('[data-mail-row][data-picked="true"]')).toHaveLength(4);
  });
});

describe("Mail's search (flag off)", () => {
  it("/ opens ⌘K's Email group as before", async () => {
    await mount({ v4: false });
    let opened: unknown = null;
    const onOpen = (e: Event) => (opened = (e as CustomEvent).detail);
    window.addEventListener("moduo:palette:open", onOpen);
    try {
      press("/");
      expect(opened).toEqual({ chip: "email" });
    } finally {
      window.removeEventListener("moduo:palette:open", onOpen);
    }
  });
});

// Mail v4 search, the final pass (S2, S3, S11, S12, S14, S20, S21): an engine at its own
// cap says "More than 500"; `in:snoozed` alone reads the Snoozed place; a Files search
// on an engine without a quiet read lists conversations, never opening each; a failed
// search says so with Retry; the last query's rows never count for the next; any of
// the asked file kinds fits; v4 switched off hands the bar's Search back; ↵ and Esc
// wait while an input method composes.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";

import { requestModuleSearch, setModuleSearchOn } from "@/components/app/search-events";
import { SearchButton } from "@/components/app/top-bar-right";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { applyTimeRegion, EMPTY_TIME_REGION, resetTimeRegionForTests } from "@/lib/time-region";

import { resetAddedSearchesForTest } from "../hooks/use-saved-searches";
import { emptyMailQuery } from "../search/query";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { SignedIn } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";
import { fileFits } from "./use-v4-search";

const wait = (ms: number) => act(async () => await new Promise((r) => setTimeout(r, ms)));
const settle = async () => {
  for (let i = 0; i < 10; i++) await wait(0);
};
const searched = async () => {
  await wait(200);
  await settle();
};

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
  applyTimeRegion({ ...EMPTY_TIME_REGION, dateOrder: "day_month", weekStart: 1 }, null);
});
afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
  window.localStorage.clear();
  resetTimeRegionForTests();
});

type Engine = ReturnType<typeof createFakeMailEngine>;

/** The desktop engine's shape: no streaming, no file filters (no quiet file read). */
function likeDesktop(engine: Engine) {
  const e = engine as unknown as MailEngine;
  delete (e as { searchStream?: unknown }).searchStream;
  delete (e as { searchFilters?: unknown }).searchFilters;
}

async function mount(opts: { extra?: string[]; tune?: (engine: Engine) => void } = {}) {
  const scenario = ["v4", ...(opts.extra ?? [])] as MailFixtureScenario[];
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  opts.tune?.(engine);
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  const compose = createFakeCompose({ now: () => V4_NOW_MS, scenario: scenario as never });
  const view = (v4: boolean) => (
    <SignedIn>
      <TooltipProvider>
        <HotkeyScope scope="email">
          <MailPage store={store} compose={compose} now={() => V4_NOW_MS} v4={v4} />
          <nav aria-label="Top bar">
            <SearchButton />
          </nav>
          <Toaster />
        </HotkeyScope>
      </TooltipProvider>
    </SignedIn>
  );
  const r = render(view(true));
  await settle();
  return { store, engine, rerender: (v4: boolean) => r.rerender(view(v4)) };
}

const field = () => screen.getByRole("combobox", { name: "Search mail" });
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-mail-row]")];

async function search(text: string) {
  if (!screen.queryByRole("combobox", { name: "Search mail" })) {
    act(() => void requestModuleSearch());
    await settle();
  }
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.keyDown(field(), { key: "Enter" });
  await searched();
}

const fakeRow = (i: number): MailThreadRow =>
  ({
    threadId: `cap:${i}`,
    accountId: "acc-northwind",
    subject: `Result ${i}`,
    snippet: "",
    senders: [{ name: "Ana", email: "ana@example.com" }],
    lastDateMs: V4_NOW_MS - i * 60_000,
    messageCount: 1,
    unread: false,
    pinned: false,
    hasAttachments: false,
    hasInvite: false,
    tab: "personal",
    priority: false,
    muted: false,
    snoozedUntilMs: null,
  }) as MailThreadRow;

describe("Mail v4 search: final pass", () => {
  it("⇧E on a search result opened from the Inbox still runs Not done (call 155 covers only the Inbox list)", async () => {
    const { engine } = await mount();
    await search("in:archive");
    expect(rows().length).toBeGreaterThan(0);
    const ops: unknown[] = [];
    const apply = engine.applyOp.bind(engine);
    engine.applyOp = async (input) => {
      ops.push(input);
      return apply(input);
    };
    const list = document.querySelector<HTMLElement>('[data-mail-pane="list"]')!;
    fireEvent.keyDown(list, { key: "j" });
    await settle();
    fireEvent.keyDown(list, { key: "E", shiftKey: true });
    await settle();
    expect(ops.length).toBeGreaterThan(0);
  });
  it("an engine that stops at its cap of 500 says More than 500 (S2)", async () => {
    await mount({
      tune: (engine) => {
        likeDesktop(engine);
        engine.search = async () => Array.from({ length: 500 }, (_, i) => fakeRow(i));
      },
    });
    await search("ana");
    expect(screen.getByText("More than 500 results, newest first")).toBeTruthy();
  });

  it("in:snoozed with words, narrowed from a capped read, never reads as exact (S2)", async () => {
    await mount({
      tune: (engine) => {
        likeDesktop(engine);
        engine.search = async () =>
          Array.from({ length: 500 }, (_, i) => ({
            ...fakeRow(i),
            snoozedUntilMs: i < 3 ? V4_NOW_MS + 3_600_000 : null,
          }));
      },
    });
    await search("ana in:snoozed");
    expect(screen.getByText("3 results among the newest 500")).toBeTruthy();
  });

  it("in:snoozed alone reads the Snoozed place, not capped search results (S2)", async () => {
    const asked: string[] = [];
    const { engine } = await mount({ tune: likeDesktop });
    const list = engine.listThreads.bind(engine);
    engine.listThreads = (input) => {
      asked.push(input.view.kind);
      return list(input);
    };
    engine.search = async () => {
      throw new Error("search shouldn't run for a place alone");
    };
    const snoozed = await list({ view: { kind: "snoozed" }, limit: 200 });
    await search("in:snoozed");
    expect(asked).toContain("snoozed");
    expect(rows().map((r) => r.getAttribute("data-thread-id"))).toEqual(
      snoozed.rows.map((r) => r.threadId),
    );
  });

  it("Files on an engine without a quiet read lists conversations, never opening each (S3)", async () => {
    let opened = 0;
    await mount({
      extra: ["searchFiles"],
      tune: (engine) => {
        likeDesktop(engine);
        const get = engine.getThread.bind(engine);
        engine.getThread = (id) => {
          opened += 1;
          return get(id);
        };
      },
    });
    const before = opened;
    await search("has:attachment");
    expect(opened).toBe(before);
    expect(document.querySelectorAll("[data-file-row]")).toHaveLength(0);
    // The conversations with files, as results (the lab's 86 files sit in 86 of them).
    expect(screen.getByText("86 results from all accounts on this computer")).toBeTruthy();
    expect(screen.queryByText("86 files")).toBeNull();
  });

  it("a failed search says so with Retry, not No results (S11)", async () => {
    let fail = true;
    await mount({
      tune: (engine) => {
        likeDesktop(engine);
        const run = engine.search.bind(engine);
        engine.search = (input) => (fail ? Promise.reject(new Error("db locked")) : run(input));
      },
    });
    await search("from:ana");
    expect(screen.queryByText(/No results/)).toBeNull();
    expect(screen.getByText("Couldn't search. Try again.")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await searched();
    expect(screen.queryByText("Couldn't search. Try again.")).toBeNull();
    expect(rows().length).toBeGreaterThan(0);
  });

  it("while the next query searches, the last one's rows don't count (S12)", async () => {
    let hold = false;
    await mount({
      tune: (engine) => {
        likeDesktop(engine);
        const run = engine.search.bind(engine);
        engine.search = (input) => (hold ? new Promise(() => {}) : run(input));
      },
    });
    await search("from:ana");
    expect(rows().length).toBeGreaterThan(0);
    hold = true;
    await search("from:ana invoice");
    expect(screen.getByText("Searching…")).toBeTruthy();
    expect(screen.queryByText(/so far/)).toBeNull();
  });

  it("has:pdf has:image fits a file of either kind (S14)", () => {
    const q = { ...emptyMailQuery(), fileKinds: ["pdf", "image"] as ("pdf" | "image")[] };
    const pdf = { id: "1", filename: "a.pdf", mime: "application/pdf", size: 10 } as never;
    const png = { id: "2", filename: "b.png", mime: "image/png", size: 10 } as never;
    const doc = { id: "3", filename: "c.docx", mime: "application/msword", size: 10 } as never;
    expect(fileFits(pdf, q)).toBe(true);
    expect(fileFits(png, q)).toBe(true);
    expect(fileFits(doc, q)).toBe(false);
    expect(fileFits(doc, emptyMailQuery())).toBe(true);
  });

  it("v4 switched off with search open hands the bar's Search back off (S20)", async () => {
    const { rerender } = await mount();
    act(() => void requestModuleSearch());
    await settle();
    const bar = () =>
      screen
        .getByRole("navigation", { name: "Top bar" })
        .querySelector<HTMLElement>("button[aria-pressed]");
    expect(bar()?.getAttribute("aria-pressed")).toBe("true");
    rerender(false);
    await settle();
    expect(bar()).toBeNull();
    act(() => setModuleSearchOn(false));
  });

  it("↵ and Esc wait while an input method composes (S21)", async () => {
    await mount();
    act(() => void requestModuleSearch());
    await settle();
    fireEvent.change(field(), { target: { value: "にほん" } });
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(field(), { key: "Escape", keyCode: 229 });
    await settle();
    // Still typing: the field is open and nothing ran.
    expect(field()).toBeTruthy();
    expect((field() as HTMLInputElement).value).toBe("にほん");
  });

  it("rings a result's avatar while two accounts are connected (call 140)", async () => {
    await mount();
    await search("from:ana");
    expect(rows().length).toBeGreaterThan(0);
    for (const r of rows()) expect(r.querySelector("[data-account-ring]")).toBeTruthy();
  });

  it("the first Esc closes only the suggestions; the next closes the search (call 99)", async () => {
    await mount();
    act(() => void requestModuleSearch());
    await settle();
    fireEvent.change(field(), { target: { value: "from:" } });
    await settle();
    expect(screen.getByRole("listbox", { name: "Suggestions" })).toBeTruthy();
    expect(field().getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(field(), { key: "Escape" });
    await settle();
    expect(screen.queryByRole("listbox", { name: "Suggestions" })).toBeNull();
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect((field() as HTMLInputElement).value).toBe("from:");
    // Typing brings them back; Esc closes them again, then the search.
    fireEvent.change(field(), { target: { value: "from:a" } });
    await settle();
    expect(screen.getByRole("listbox", { name: "Suggestions" })).toBeTruthy();
    fireEvent.keyDown(field(), { key: "Escape" });
    await settle();
    fireEvent.keyDown(field(), { key: "Escape" });
    await settle();
    expect(screen.queryByRole("combobox", { name: "Search mail" })).toBeNull();
  });
});

// Mail v4 final pass (list, keys and places): keys stay off the list while a dialog or
// menu is open (L1), ⌘A picks only what an opened group shows (L2), Sections and Cards
// page past the first 200 and count unread from the engine (L3), a folded grouped
// sender acts whole (L6), `[` `]` walk the sections (L7), Full reads on past row 200
// (L8), leaving a group lands on its row (L9), a Done in a card stays in the card (L16),
// and `u` right after opening sticks (L18).

import { MAIL_FLAG_BITS } from "@contracts/mail";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { useBottomBarMode } from "@/components/app/bottom-bar-mode";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import { mailViewKey } from "@/lib/runtime.types";
import type { MailEngine, MailView } from "@/lib/runtime.types.mail-engine";

import { MAIL_PAGE, pinnedFirst } from "../shell/use-thread-window";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { FIXTURE_NOW_MS, generateFixture } from "../testing/fixture";
import { pinPlatform } from "../testing/platform";
import { SignedIn } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";
import { setUnreadOnly } from "./unread-filter";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 10) => {
  for (let i = 0; i < n; i++) await tick();
};
const wait = (ms: number) => act(async () => await new Promise((r) => setTimeout(r, ms)));

let mode: ReturnType<typeof useBottomBarMode> = null;
function BarProbe() {
  mode = useBottomBarMode();
  return null;
}

let unpin = () => {};
afterAll(() => unpin());
beforeAll(() => {
  unpin = pinPlatform("MacIntel");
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
  mode = null;
});
afterEach(() => {
  setUnreadOnly(false);
  cleanup();
  window.localStorage.clear();
});

type Mount = {
  scenario?: MailFixtureScenario[];
  big?: number;
  /** Changes the big fixture's messages before the engine loads them. */
  edit?: (fixture: ReturnType<typeof generateFixture>) => void;
  inbox?: "tabs" | "sections" | "cards" | "simple";
  initialThreadId?: string;
};

async function mount(o: Mount = {}) {
  const scenario = o.scenario ?? ["v4"];
  const big = o.big ? generateFixture({ messages: o.big }) : null;
  if (big) o.edit?.(big);
  const engine = big
    ? createFakeMailEngine({
        fixture: big,
        now: () => FIXTURE_NOW_MS,
      })
    : createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  if (!o.big) {
    window.localStorage.setItem("moduo:mail:engine", "fixture");
    window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  }
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  const inbox = o.inbox;
  if (inbox) store.setState((s) => ({ behavior: { ...s.behavior, inbox } }));
  engine.subscribe((e) => {
    if (e.kind === "threads_changed")
      store.setState((s) => ({ threadsVersion: s.threadsVersion + 1 }));
  });
  const now = () => (o.big ? FIXTURE_NOW_MS : V4_NOW_MS);
  render(
    <SignedIn>
      <TooltipProvider>
        <HotkeyScope scope="email">
          <BarProbe />
          <MailPage
            store={store}
            compose={createFakeCompose({ now })}
            now={now}
            initialThreadId={o.initialThreadId}
            v4
          />
        </HotkeyScope>
      </TooltipProvider>
    </SignedIn>,
  );
  await settle();
  return { store, engine };
}

function key(k: string, init: KeyboardEventInit = {}) {
  const code = /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : k;
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: k, code, bubbles: true, cancelable: true, ...init }),
    );
  });
}
const press = async (k: string, init: KeyboardEventInit = {}) => {
  key(k, init);
  await settle();
};
const list = () => document.querySelector<HTMLElement>('[data-mail-pane="list"]')!;
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-thread-id="${id}"]`);
const cursorRow = () => document.querySelector<HTMLElement>('[data-mail-row][data-cursor="true"]');
const INBOX: MailView = { kind: "unified", role: "inbox" };

async function inboxIds(engine: MailEngine, tab: "personal" | "notifications" | null = null) {
  const page = await engine.listThreads({
    view: INBOX,
    tab: tab ? { kind: tab } : null,
    limit: 5000,
  });
  return page.rows.map((r) => r.threadId);
}

async function openNotifications() {
  fireEvent.click(within(list()).getByRole("button", { name: /^Notifications/ }));
  await settle();
}

/** j until the cursor is on the grouped sender's row. */
async function cursorToGroup() {
  for (let i = 0; i < 10 && !cursorRow()?.hasAttribute("data-mail-group"); i++) await press("j");
  expect(cursorRow()?.hasAttribute("data-mail-group")).toBe(true);
}

describe("keys and an open dialog or menu (L1)", () => {
  it("e does nothing behind the keys sheet; it works again once the sheet closes", async () => {
    const { engine } = await mount();
    await press("j");
    expect(cursorRow()?.dataset.threadId).toBe("v4:t1");
    await press("?", { shiftKey: true, code: "Slash" });
    screen.getByRole("dialog", { name: /keys/ });
    await press("e");
    await press("#", { shiftKey: true, code: "Digit3" });
    expect(await inboxIds(engine)).toContain("v4:t1");
    // Esc closes the sheet; the list's keys come back.
    await press("Escape");
    expect(screen.queryByRole("dialog", { name: /keys/ })).toBeNull();
    await press("e");
    expect(await inboxIds(engine)).not.toContain("v4:t1");
  });

  it("j doesn't walk the list behind the Display menu", async () => {
    await mount();
    await press("j");
    fireEvent.click(screen.getByRole("button", { name: "Display" }));
    await settle();
    expect(
      document.querySelector(
        '[data-state="open"][role="dialog"], [data-state="open"][role="menu"]',
      ),
    ).toBeTruthy();
    await press("j");
    expect(cursorRow()?.dataset.threadId).toBe("v4:t1");
  });
});

describe("a folded grouped sender (L6, L2, L9)", () => {
  it("e on its row takes every conversation in it, as its hover Done does", async () => {
    const { engine } = await mount({ scenario: ["v4", "grouped"] });
    await openNotifications();
    const group = list().querySelector<HTMLElement>("[data-mail-group]")!;
    const count = Number(group.querySelector('[data-flag="grouped"]')!.textContent!.split(" ")[0]);
    const before = (await inboxIds(engine, "notifications")).length;
    await cursorToGroup();
    await press("e");
    expect((await inboxIds(engine, "notifications")).length).toBe(before - count);
  });

  it("reading its newest in Full, e takes only that one", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4", "grouped"], now: () => V4_NOW_MS });
    const gh = (
      await engine.listThreads({ view: INBOX, tab: { kind: "notifications" }, limit: 50 })
    ).rows.filter((r) => r.senders.some((x) => x.email === "notifications@github.example"));
    expect(gh.length).toBeGreaterThan(1);
    // Simple list: the whole Inbox, the group folded in it.
    const { engine: live } = await mount({
      scenario: ["v4", "grouped"],
      inbox: "simple",
      initialThreadId: gh[0]!.threadId,
    });
    expect(document.querySelector("[data-reader-v4]")?.getAttribute("data-reader-v4")).toBe(
      gh[0]!.threadId,
    );
    const before = (await inboxIds(live)).length;
    await press("e");
    expect((await inboxIds(live)).length).toBe(before - 1);
  });

  it("x picks the whole group: the bar counts all of it", async () => {
    await mount({ scenario: ["v4", "grouped"] });
    await openNotifications();
    await cursorToGroup();
    const count = Number(
      cursorRow()!.querySelector('[data-flag="grouped"]')!.textContent!.split(" ")[0],
    );
    await press("x");
    expect(mode?.lead).toBe(`${count} selected`);
    await press("x");
    expect(mode).toBeNull();
  });

  it("⌘A in an opened group picks its rows, never the whole tab behind it", async () => {
    await mount({ scenario: ["v4", "grouped"] });
    await openNotifications();
    fireEvent.click(list().querySelector<HTMLElement>("[data-mail-group]")!);
    await settle();
    const shown = list().querySelectorAll("[data-mail-row]").length;
    await press("a", { metaKey: true, code: "KeyA" });
    await settle();
    expect(mode?.lead).toBe(`${shown} selected`);
  });

  it("⌘A under Unread only picks the unread rows shown, never the read mail it hides", async () => {
    await mount({});
    act(() => setUnreadOnly(true));
    await settle();
    const shown = list().querySelectorAll("[data-mail-row]").length;
    expect(shown).toBeGreaterThan(0);
    await press("a", { metaKey: true, code: "KeyA" });
    await settle();
    expect(mode?.lead).toBe(`${shown} selected`);
  });

  it("Unread only reads on past pages with nothing unread, so it never says so falsely", async () => {
    await mount({
      big: 3000,
      inbox: "simple",
      edit: (f) => {
        // Everything read except the oldest few: the first pages hold nothing unread.
        const byAge = [...f.messages].sort((a, b) => a.dateMs - b.dateMs);
        const keep = new Set(byAge.slice(0, 40));
        for (const m of f.messages) if (!keep.has(m)) m.flags |= MAIL_FLAG_BITS.seen;
      },
    });
    act(() => setUnreadOnly(true));
    for (let i = 0; i < 30 && list().querySelectorAll("[data-mail-row]").length === 0; i++)
      await settle(20);
    expect(list().querySelectorAll("[data-mail-row]").length).toBeGreaterThan(0);
    expect(list().textContent).not.toContain("Nothing unread");
  });

  it("Unread only stops reading on its own when nothing is unread", async () => {
    await mount({
      big: 3000,
      inbox: "simple",
      edit: (f) => {
        for (const m of f.messages) m.flags |= MAIL_FLAG_BITS.seen;
      },
    });
    act(() => setUnreadOnly(true));
    for (let i = 0; i < 40 && !list().querySelector("[data-unread-empty]"); i++) await settle(20);
    expect(list().querySelector("[data-unread-empty]")?.textContent).toMatch(/^Nothing unread/);
  });

  it("Esc out of an opened group puts the cursor on the group's row", async () => {
    await mount({ scenario: ["v4", "grouped"] });
    await openNotifications();
    fireEvent.click(list().querySelector<HTMLElement>("[data-mail-group]")!);
    await settle();
    await press("j");
    await press("j");
    await press("Escape");
    expect(cursorRow()?.hasAttribute("data-mail-group")).toBe(true);
  });
});

describe("[ and ] outside the Tabs layout (L7)", () => {
  it("Sections: ] goes to the next section's first row and keeps the list as it was", async () => {
    await mount({ inbox: "sections" });
    await press("j");
    expect(cursorRow()?.closest("[data-section]")?.getAttribute("data-section")).toBe("people");
    await press("]");
    expect(cursorRow()?.closest("[data-section]")?.getAttribute("data-section")).toBe(
      "notifications",
    );
    await press("[");
    expect(cursorRow()?.closest("[data-section]")?.getAttribute("data-section")).toBe("people");
  });

  it("Simple list: [ and ] do nothing; an opened group stays open", async () => {
    await mount({ scenario: ["v4", "grouped"], inbox: "simple" });
    fireEvent.click(list().querySelector<HTMLElement>("[data-mail-group]")!);
    await settle();
    within(list()).getByRole("heading", { name: "GitHub" });
    await press("j");
    const at = cursorRow()?.dataset.threadId;
    await press("]");
    await press("[");
    within(list()).getByRole("heading", { name: "GitHub" });
    expect(cursorRow()?.dataset.threadId).toBe(at);
  });
});

describe("Cards: Done inside a card (L16)", () => {
  it("steps to the card's next row, never into the next card", async () => {
    const { engine } = await mount({ inbox: "cards" });
    const people = () => list().querySelector<HTMLElement>('[data-card="people"]')!;
    const peopleRows = await (async () => {
      const rows = (await engine.listThreads({ view: INBOX, limit: 100 })).rows;
      return rows.filter((r) => r.tab !== "notifications" && r.tab !== "newsletters");
    })();
    expect(peopleRows.length).toBeGreaterThan(3);
    const third = people().querySelectorAll<HTMLElement>("[data-mail-row]")[2]!;
    fireEvent.click(third);
    await settle();
    // Full: the click opened it; Esc goes back to the cards with it selected.
    await press("Escape");
    expect(cursorRow()?.dataset.threadId).toBe(third.dataset.threadId);
    await press("e");
    expect(cursorRow()?.closest("[data-card]")?.getAttribute("data-card")).toBe("people");
  });
});

describe("u right after opening (L18)", () => {
  it("marks the email unread, and the read waiting to go doesn't undo it", async () => {
    const { engine } = await mount();
    const unread = (
      await engine.listThreads({ view: INBOX, tab: { kind: "personal" }, limit: 50 })
    ).rows.find((r) => r.unread)!;
    fireEvent.click(rowOf(unread.threadId)!);
    await settle(2);
    await press("u");
    await wait(700);
    await settle();
    expect((await engine.getThread(unread.threadId))?.row.unread).toBe(true);
  });
});

describe("past the first 200 conversations (L3, L8)", () => {
  it("Full with an email open: j near the loaded end reads the next page", async () => {
    const engine = createFakeMailEngine({
      fixture: generateFixture({ messages: 3000 }),
      now: () => FIXTURE_NOW_MS,
    });
    // The list's first page, as it orders it.
    const page = await engine.listThreads({ view: INBOX, limit: MAIL_PAGE });
    expect(page.next).not.toBeNull();
    const first = pinnedFirst(page.rows).map((r) => r.threadId);
    // The 196th open in Full (a deep link): the list isn't drawn while it reads.
    await mount({ big: 3000, inbox: "simple", initialThreadId: first[195] });
    await settle(20);
    expect(document.querySelector('[data-mail-pane="list"]')).toBeNull();
    const reading = () =>
      document.querySelector("[data-reader-v4]")?.getAttribute("data-reader-v4");
    expect(reading()).toBe(first[195]);
    for (let i = 0; i < 10; i++) await press("j");
    await settle(10);
    // It walked past the first page instead of stopping at its last row.
    expect(first).not.toContain(reading());
  });

  it("Sections: the heads count unread from the engine, not the loaded 200", async () => {
    const { engine } = await mount({ big: 3000, inbox: "sections" });
    const counts = await engine.counts();
    const personal = counts.byViewKey[mailViewKey(INBOX, { kind: "personal" })] ?? 0;
    const custom = Object.entries(counts.byViewKey)
      .filter(([k]) => k.startsWith(`${mailViewKey(INBOX)}|custom:`))
      .reduce((n, [, v]) => n + v, 0);
    const head = list().querySelector<HTMLElement>('[data-section="people"] .tabular-nums');
    expect(Number(head?.textContent)).toBe(personal + custom);
  });

  it("Sections: Show more, then the end of the list reads the next page", async () => {
    const { engine } = await mount({ big: 3000, inbox: "sections" });
    const all = (await engine.listThreads({ view: INBOX, limit: 5000 })).rows;
    const isPeople = (r: { tab: string }) => r.tab !== "notifications" && r.tab !== "newsletters";
    const total = all.filter(isPeople).length;
    // More People than the first page holds.
    expect(total).toBeGreaterThan(all.slice(0, MAIL_PAGE).filter(isPeople).length);
    const more = within(list()).getByRole("button", { name: /^Show \d+ more in People/ });
    fireEvent.click(more);
    await settle(40);
    const people = list().querySelectorAll('[data-section="people"] [data-mail-row]').length;
    expect(people).toBe(total);
  });
});

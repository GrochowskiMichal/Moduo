// MV4-2: Mail v4's list on the v4 fixture world (specs/mail-v4.md §2; AC10–AC18, AC70).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { useBottomBarMode } from "@/components/app/bottom-bar-mode";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { sanitizeMailBehavior } from "../engine/behavior";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { pinPlatform } from "../testing/platform";
import { SignedIn } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async () => {
  for (let i = 0; i < 8; i++) await tick();
};

let mode: ReturnType<typeof useBottomBarMode> = null;
function BarProbe() {
  mode = useBottomBarMode();
  return null;
}

// The drawn keys are a Mac's (⇧S); windows-look.test.tsx pins Windows' words.
let unpin = () => {};
afterAll(() => unpin());
beforeAll(() => {
  unpin = pinPlatform("MacIntel");
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
beforeEach(() => {
  window.localStorage.clear();
  // Wide enough for the right card beside the centre (it floats below 1200 px).
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
  resetGroupedSendersForTest();
  resetSearchTabsForTest();
  mode = null;
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

async function mountV4(scenario: MailFixtureScenario[] = ["v4"], initialThreadId?: string) {
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  const ui = render(
    <SignedIn>
      <TooltipProvider>
        <HotkeyScope scope="email">
          <BarProbe />
          <MailPage
            store={store}
            compose={createFakeCompose()}
            now={() => V4_NOW_MS}
            initialThreadId={initialThreadId}
            v4
          />
        </HotkeyScope>
      </TooltipProvider>
    </SignedIn>,
  );
  await settle();
  return { ui, store, engine };
}

const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }),
    );
  });
const list = () => document.querySelector<HTMLElement>('[data-mail-pane="list"]')!;
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-thread-id="${id}"]`);
const tabs = () =>
  [...list().querySelectorAll<HTMLButtonElement>("button[data-tab]")]
    .filter((b) => !b.closest('[aria-hidden="true"]'))
    .map((b) => b.textContent?.replace(/,| unread/g, "").trim());

describe("Mail v4's list", () => {
  it("draws the rows as #default does: the newest sender, the count, the flags", async () => {
    await mountV4();
    const ana = rowOf("v4:t1")!;
    expect(ana.querySelector("[data-row-who]")?.textContent).toBe("Ana Ruiz4");
    expect(ana.querySelector('[data-flag="task"]')?.textContent).toMatch(/^Task due /);
    expect(rowOf("v4:t4")!.querySelector('[data-flag="assigned"]')?.textContent).toBe(
      "Assigned to Tomasz",
    );
    // Two accounts: an account ring on every row.
    expect(ana.querySelector("[data-account-ring]")).toBeTruthy();
    // The header has no count line; the tabs carry the unread counts (AC6, AC11).
    expect(tabs()).toEqual(["Personal3", "Fjordline", "Notifications2", "Newsletters1"]);
    within(list()).getByRole("heading", { name: "Inbox" });
  });

  it("rings avatars in every list while two accounts are connected (call 140)", async () => {
    const { store } = await mountV4();
    // Personal holds Home's mail beside Northwind's: every row has its account ring.
    expect(rowOf("v4:t1")!.querySelector("[data-account-ring]")).toBeTruthy();
    // Fjordline's rows come from Northwind only: still ringed, so rings never pop in
    // mid-scroll when a later page brings the other account's mail.
    const fjordline = [...list().querySelectorAll<HTMLButtonElement>("button[data-tab]")].find(
      (b) => !b.closest('[aria-hidden="true"]') && b.textContent?.startsWith("Fjordline"),
    )!;
    fireEvent.click(fjordline);
    await settle();
    expect(rowOf("v4:t1")!.querySelector("[data-account-ring]")).toBeTruthy();
    // With one account connected: plain filled avatars.
    act(() => store.setState((st) => ({ accounts: st.accounts.slice(0, 1) })));
    await settle();
    expect(rowOf("v4:t1")!.querySelector("[data-account-ring]")).toBeNull();
    expect(rowOf("v4:t1")!.querySelector("[data-avatar]")).toBeTruthy();
  });

  it("Cards draws each row as #cards does: the name alone, bolder when unread, the subject quiet", async () => {
    const { store } = await mountV4();
    act(() => store.setState((st) => ({ behavior: { ...st.behavior, inbox: "cards" } })));
    await settle();
    const sam = rowOf("v4:t2")!;
    expect(sam.querySelector("[data-unread-dot]")).toBeNull();
    expect(sam.querySelector("[data-row-who]")?.className).toContain("font-semibold");
    expect(sam.querySelector("[data-row-subject]")?.className).not.toContain("font-semibold");
    expect(rowOf("v4:t1")!.querySelector("[data-row-who]")?.textContent).toBe("Ana Ruiz");
    // The name still says it's unread.
    expect(sam.querySelector("[data-row-name]")?.textContent).toContain("unread");
  });

  it("the left panel's accounts say Offline, or a failed sync's last known count and Couldn't sync (#offline, #error)", async () => {
    await mountV4(["v4", "error"]);
    const places = screen.getByRole("navigation", { name: "Mail places" });
    const bad = places.querySelector<HTMLElement>("[data-account-error]")!;
    expect(bad.textContent).toBe("Couldn't sync");
    const row = places.querySelector<HTMLElement>(
      `[data-account-row="${bad.dataset.accountError}"]`,
    )!;
    expect(row.textContent).toMatch(/last known \d+/);
    expect(row.textContent).toContain("couldn't sync");
    cleanup();
    await mountV4(["v4", "offline"]);
    const off = screen.getByRole("navigation", { name: "Mail places" });
    const rows = [...off.querySelectorAll<HTMLElement>("[data-account-row]")];
    expect(rows.length).toBe(2);
    for (const r of rows) expect(r.textContent).toContain("Offline");
    expect(off.querySelector("[data-account-error]")).toBeNull();
  });

  it("past six saved searches the left panel lists four and N more; a click lists them all (#long)", async () => {
    await mountV4(["v4", "long"]);
    const saved = screen.getByRole("region", { name: "Saved searches" });
    const labels = () =>
      [...saved.querySelectorAll('[data-slot="nav-row-label"]')].map((el) => el.textContent);
    const before = labels();
    expect(before).toHaveLength(5);
    const more = before[4]!;
    expect(more).toMatch(/^\d+ more$/);
    fireEvent.click(within(saved).getByText(more));
    await settle();
    expect(labels()).toHaveLength(4 + Number(more.split(" ")[0]));
  });

  it("reads each row's parts with commas (AC70)", async () => {
    await mountV4();
    const name = rowOf("v4:t2")!.querySelector("[data-row-name]")?.textContent ?? "";
    expect(name.startsWith("Sam Oduya, unread, ")).toBe(true);
    expect(name).toContain("Can we meet next week about the rebrand?");
  });

  it("swaps the date for Done, Snooze, Set aside and Task on hover, each with its key", async () => {
    await mountV4();
    const actions = rowOf("v4:t2")!.querySelector("[data-row-actions]")!;
    expect(
      [...actions.querySelectorAll("[data-row-action]")].map((a) => a.getAttribute("title")),
    ).toEqual(["Done (e)", "Snooze (s)", "Set aside (⇧S)", "Task (t)"]);
  });

  it("Set aside has its own icon, never Archived's box (call 158)", async () => {
    await mountV4();
    const places = screen.getByRole("navigation", { name: "Mail places" });
    const icon = (el: Element | null | undefined) =>
      el?.querySelector("svg")?.getAttribute("class") ?? "";
    const aside = within(places).getByText("Set aside").closest("[data-slot='nav-row']");
    expect(icon(aside)).toContain("lucide-bookmark");
    expect(document.querySelectorAll("svg.lucide-bookmark").length).toBeGreaterThan(0);
    // Archived (the footer) keeps the box; nothing Set aside draws it.
    expect(icon(aside)).not.toContain("lucide-archive");
    const hover = rowOf("v4:t2")!.querySelector('[data-row-action][title="Set aside (⇧S)"]');
    expect(icon(hover)).toContain("lucide-bookmark");
  });

  it("hangs the unread dot left of the name, so names line up with subjects (call 160)", async () => {
    for (const density of ["comfortable", "compact", "dense"] as const) {
      const { store } = await mountV4();
      act(() => store.setState((st) => ({ behavior: { ...st.behavior, density } })));
      await settle();
      const sam = rowOf("v4:t2")!;
      const dot = sam.querySelector<HTMLElement>("[data-unread-dot]")!;
      // Outside the name's flow: positioned in the gap, the name's own text starts at 0.
      expect(dot.className).toContain("absolute");
      expect(dot.className).toContain("right-full");
      expect(dot.parentElement?.hasAttribute("data-row-who")).toBe(true);
      expect(dot.parentElement?.className).toContain("relative");
      // A read row keeps no hidden dot taking room.
      expect(rowOf("v4:t1")!.querySelector("[data-unread-dot]")).toBeNull();
      cleanup();
    }
  });

  it("starts a new person on Full, Tabs, Comfortable and remembers a Display change (AC10)", async () => {
    expect(sanitizeMailBehavior({})).toMatchObject({
      layout: "full",
      inbox: "tabs",
      density: "comfortable",
    });
    await mountV4();
    fireEvent.click(screen.getByRole("button", { name: "Display" }));
    await tick();
    fireEvent.click(screen.getByRole("radio", { name: "Sections" }));
    await settle();
    expect(list().querySelector('[data-section="people"]')).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem("moduo:mail:behavior") ?? "{}").inbox).toBe(
      "sections",
    );
    fireEvent.click(screen.getByRole("radio", { name: "Dense" }));
    await settle();
    const dense = rowOf("v4:t1")!;
    expect(dense.getAttribute("data-row-density")).toBe("dense");
    expect(dense.querySelector("[data-row-snippet]")).toBeNull();
  });

  it("Full: Enter opens the email in place of the list; Esc comes back with the row selected", async () => {
    await mountV4();
    await key("j");
    expect(rowOf("v4:t1")!.getAttribute("data-cursor")).toBe("true");
    await key("Enter");
    await settle();
    expect(document.querySelector('[data-mail-pane="list"]')).toBeNull();
    expect(document.querySelector('[data-mail-pane="reader"]')).toBeTruthy();
    await key("Escape");
    await settle();
    expect(rowOf("v4:t1")!.getAttribute("data-cursor")).toBe("true");
  });

  it("Full: an email opened from outside (a deep link) opens in place", async () => {
    await mountV4(["v4"], "v4:t2");
    expect(document.querySelector('[data-mail-pane="list"]')).toBeNull();
    expect(document.querySelector('[data-mail-pane="reader"]')).toBeTruthy();
  });

  it("Enter opens a newsletter in Full on the first press", async () => {
    await mountV4();
    const tab = [...list().querySelectorAll<HTMLElement>("button[data-tab]")].find((b) =>
      b.textContent?.startsWith("Newsletters"),
    )!;
    fireEvent.click(tab);
    await settle();
    await key("j");
    await key("Enter");
    await settle();
    expect(document.querySelector('[data-mail-pane="reader"]')).toBeTruthy();
  });

  it("Split keeps the list and the email side by side", async () => {
    await mountV4();
    fireEvent.click(screen.getByRole("button", { name: "Display" }));
    await tick();
    fireEvent.click(screen.getByRole("radio", { name: "Split" }));
    await settle();
    expect(document.querySelector('[data-mail-pane="list"]')).toBeTruthy();
    expect(document.querySelector('[data-mail-pane="reader"]')).toBeTruthy();
  });

  it("several selected: avatars turn to checks, the bar's mode row and the who-summary (AC16)", async () => {
    await mountV4();
    await key("j");
    await key("x");
    await key("j");
    await key("x");
    await settle();
    expect(rowOf("v4:t1")!.querySelector('[data-avatar][data-picked="true"]')).toBeTruthy();
    expect(mode?.lead).toBe("2 selected");
    expect(mode?.actions.map((a) => `${a.label} ${a.keyHint}`)).toEqual([
      // Lowercase, as the keys sheet and the reader's toolbar write them (D2).
      "Done e",
      "Snooze s",
      "Set aside ⇧S",
      "Make tasks t",
      "Move m",
    ]);
    expect(mode?.end?.map((a) => `${a.label} ${a.keyHint}`)).toEqual(["Clear Esc"]);
    screen.getByText("2 conversations from 2 people");
    await key("Escape");
    await settle();
    expect(mode).toBeNull();
  });

  it("a saved search's tab has an × that removes it at once; ⌘Z puts it back, nothing else", async () => {
    const { store } = await mountV4();
    await key("j");
    await key("e");
    await settle();
    const undoable = store.getState().undoStack.length;
    fireEvent.click(screen.getByRole("button", { name: "Remove the Fjordline tab" }));
    await settle();
    expect(tabs()).not.toContain("Fjordline");
    await key("z", { code: "KeyZ" });
    await settle();
    expect(tabs()).toContain("Fjordline");
    expect(store.getState().undoStack.length).toBe(undoable);
  });

  it("a grouped sender is one row; opening it lists theirs with Done all and Back (AC15)", async () => {
    await mountV4(["v4", "grouped"]);
    fireEvent.click(within(list()).getByRole("button", { name: /^Notifications/ }));
    await settle();
    const gh = list().querySelector<HTMLElement>("[data-mail-group]")!;
    expect(gh.querySelector('[data-flag="grouped"]')?.textContent).toBe("4 grouped");
    fireEvent.click(gh);
    await settle();
    within(list()).getByRole("heading", { name: "GitHub" });
    within(list()).getByRole("button", { name: /Done all/ });
    expect(list().querySelectorAll("[data-mail-row]")).toHaveLength(4);
    await key("Escape");
    await settle();
    expect(list().querySelector("[data-mail-group]")).toBeTruthy();
  });

  it("a clear tab says so; empty tabs hide but the current one stays (AC11, AC18)", async () => {
    await mountV4(["v4", "clear"]);
    screen.getByText("Personal is clear");
    expect(tabs()).toEqual(["Personal", "Fjordline", "Notifications2"]);
  });

  it("a failed read keeps the rows that loaded and never looks clear (AC18)", async () => {
    await mountV4(["v4", "error"]);
    screen.getByText("Northwind Studio's mail couldn't load. Its server didn't answer.");
    screen.getByText("6 conversations from Northwind Studio aren't shown until it loads.");
    expect(screen.queryByText(/is clear/)).toBeNull();
    expect(rowOf("v4:t7")).toBeTruthy();
  });
});

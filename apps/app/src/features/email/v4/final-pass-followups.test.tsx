// Mail v4 final pass, follow-ups: a saved search's Make a tab only while the Inbox
// shows Tabs (S1), the Outbox's one note above its rows (D11), and Manage
// subscriptions from the Newsletters section and card, with the Newsletters tab kept
// when it's empty (S9).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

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
const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) await tick();
};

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
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

type Inbox = "tabs" | "sections" | "cards" | "simple";

async function mount(extra: string[] = [], inbox?: Inbox) {
  const scenario = ["v4", ...extra] as MailFixtureScenario[];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  if (inbox) store.setState((s) => ({ behavior: { ...s.behavior, inbox } }));
  const compose = createFakeCompose({ now: () => V4_NOW_MS, scenario: scenario as never });
  render(
    <SignedIn>
      <TooltipProvider>
        <HotkeyScope scope="email">
          <MailPage store={store} compose={compose} now={() => V4_NOW_MS} v4 />
        </HotkeyScope>
      </TooltipProvider>
    </SignedIn>,
  );
  await settle();
  return { store, engine };
}

const places = () => screen.getByRole("navigation", { name: "Mail places" });
const list = () => document.querySelector<HTMLElement>('[data-mail-pane="list"]')!;

async function openSavedMenu(name: string) {
  const saved = within(places()).getByRole("region", { name: "Saved searches" });
  fireEvent.keyDown(within(saved).getByRole("button", { name: `${name} options` }), {
    key: "Enter",
  });
  await settle();
}

describe("a saved search's Make a tab (S1)", () => {
  it("is offered while the Inbox shows Tabs", async () => {
    await mount([], "tabs");
    await openSavedMenu("Invoices this month");
    expect(screen.getByRole("menuitem", { name: /Make a tab/ })).toBeTruthy();
  });

  it("isn't offered in Sections", async () => {
    await mount([], "sections");
    await openSavedMenu("Invoices this month");
    expect(screen.queryByRole("menuitem", { name: /Make a tab/ })).toBeNull();
    screen.getByRole("menuitem", { name: "Rename" });
  });
});

describe("the Outbox's note (D11)", () => {
  it("says once, above the rows, that it sends while Moduo is open", async () => {
    await mount(["outbox"]);
    fireEvent.click(within(places()).getByText("Outbox"));
    await settle();
    const lines = within(list()).getAllByText("Sends while Moduo is open on this computer");
    expect(lines).toHaveLength(1);
    expect(lines[0]!.closest("[data-mail-line]")).toBeTruthy();
  });

  it("isn't on the Inbox", async () => {
    await mount(["outbox"]);
    expect(within(list()).queryByText("Sends while Moduo is open on this computer")).toBeNull();
  });
});

describe("Manage subscriptions outside Tabs (S9)", () => {
  const openFrom = async (scope: HTMLElement) => {
    fireEvent.keyDown(within(scope).getByRole("button", { name: "Newsletters menu" }), {
      key: "Enter",
    });
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: "Manage subscriptions" }));
    await settle(20);
    const subs = document.querySelector<HTMLElement>("[data-mail-subscriptions]")!;
    within(subs).getByRole("heading", { name: "Subscriptions" });
  };

  it("opens from the Newsletters section's header", async () => {
    await mount(["subscriptions"], "sections");
    const section = list().querySelector<HTMLElement>('[data-section="newsletters"]')!;
    // Only Newsletters has the menu.
    const people = list().querySelector<HTMLElement>('[data-section="people"]')!;
    expect(within(people).queryByRole("button", { name: /menu$/ })).toBeNull();
    await openFrom(section);
  });

  it("opens from the Newsletters card's header", async () => {
    await mount(["subscriptions"], "cards");
    await openFrom(list().querySelector<HTMLElement>('[data-card="newsletters"]')!);
  });
});

describe("⇧E in the Inbox outside a section, card or group (call 155 a)", () => {
  it("does nothing: no op runs and the cursor stays", async () => {
    const { engine } = await mount([], "simple");
    const ops: unknown[] = [];
    const apply = engine.applyOp.bind(engine);
    engine.applyOp = async (input) => {
      ops.push(input);
      return apply(input);
    };
    const cursor = () =>
      list().querySelector<HTMLElement>('[data-cursor="true"], [aria-selected="true"]')?.dataset
        .threadId;
    fireEvent.keyDown(list(), { key: "j" });
    await settle();
    const before = cursor();
    expect(before).toBeTruthy();
    fireEvent.keyDown(list(), { key: "E", shiftKey: true });
    await settle();
    expect(ops).toEqual([]);
    expect(cursor()).toBe(before);
  });
});

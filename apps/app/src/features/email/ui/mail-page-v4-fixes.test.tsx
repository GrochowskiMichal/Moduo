// Mail v4 audit fixes on the page: Subscriptions reads Inbox and Archive for accounts
// without All Mail (E7), and Move refuses a pick across accounts (L5).

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { MailEngine } from "@/lib/runtime.types.mail-engine";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { SignedIn } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { resetGroupedSendersForTest } from "../v4/grouped-senders";
import { resetSearchTabsForTest } from "../v4/saved-tabs";
import { MailPage } from "./mail-page";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) await tick();
};

function press(key: string) {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true }),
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
});
afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
  window.localStorage.clear();
});

async function mount(extra: string[] = [], tweak?: (engine: MailEngine) => void) {
  const scenario = ["v4", ...extra] as MailFixtureScenario[];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  tweak?.(engine);
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  render(
    <SignedIn>
      <TooltipProvider>
        <HotkeyScope scope="email">
          <MailPage
            store={store}
            compose={createFakeCompose({ now: () => V4_NOW_MS })}
            now={() => V4_NOW_MS}
            v4
          />
          <Toaster />
        </HotkeyScope>
      </TooltipProvider>
    </SignedIn>,
  );
  await settle();
  return { engine, store };
}

async function openSubscriptions() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Newsletters tab menu" }), {
    key: "Enter",
  });
  await settle();
  fireEvent.click(screen.getByRole("menuitem", { name: "Manage subscriptions" }));
  await settle(20);
}

describe("Subscriptions without All Mail (E7)", () => {
  it("reads the Inbox and the Archive when All Mail can't be read", async () => {
    const roles: string[] = [];
    await mount(["subscriptions"], (engine) => {
      const list = engine.listThreads.bind(engine);
      engine.listThreads = async (q) => {
        const role = q.view.kind === "unified" ? q.view.role : "";
        roles.push(role);
        if (role === "all") throw new Error("no All Mail here");
        return list(q);
      };
    });
    await openSubscriptions();
    expect(roles).toEqual(expect.arrayContaining(["all", "inbox", "archive"]));
    const subs = document.querySelector<HTMLElement>("[data-mail-subscriptions]");
    expect(subs?.textContent).toContain("Field Notes");
  });

  it("says so when nothing can be read, instead of a dead menu item", async () => {
    await mount(["subscriptions"], (engine) => {
      const list = engine.listThreads.bind(engine);
      engine.listThreads = async (q) => {
        if (q.tab?.kind === "newsletters") throw new Error("offline");
        return list(q);
      };
    });
    await openSubscriptions();
    expect(document.querySelector("[data-mail-subscriptions]")).toBeNull();
    expect(screen.getByText("Couldn't read your subscriptions. Try again.")).toBeTruthy();
  });
});

describe("Move across accounts (L5)", () => {
  it("refuses a pick that spans two accounts", async () => {
    const { engine } = await mount();
    const ids = [...document.querySelectorAll<HTMLElement>("[data-thread-id]")].map(
      (r) => r.dataset.threadId!,
    );
    const accountOf = new Map<string, string>();
    for (const id of ids) accountOf.set(id, (await engine.getThread(id))?.row.accountId ?? "");
    const first = accountOf.get(ids[0]!);
    const other = ids.findIndex((id) => accountOf.get(id) !== first);
    expect(other).toBeGreaterThan(0);
    press("j");
    await settle();
    press("x");
    await settle();
    for (let i = 0; i < other; i++) press("j");
    await settle();
    press("x");
    await settle();
    expect(document.querySelectorAll('[data-avatar][data-picked="true"]')).toHaveLength(2);
    press("m");
    await settle(20);
    expect(screen.getByText("Move works one account at a time.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

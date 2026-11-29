// MV4-13: Mail v4's first run and first sync (specs/mail-v4.md §15, §1, §11, AC65;
// #first-run, #first-sync, 2a:first-error, 2a:first-offline).

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { dispatchCreateNew } from "@/components/app/create-events";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { WorkspaceContext, type WorkspaceContextValue } from "../../workspaces/workspace-context";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { FIXTURE_REFUSAL } from "../testing/fake-connect";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { SignedIn } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { V4FirstRunPage } from "./first-run";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 8) => {
  for (let i = 0; i < n; i++) await tick();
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
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  delete (navigator as { onLine?: boolean }).onLine;
});

async function mount(
  extra: MailFixtureScenario[],
  opts: { v4?: boolean; loaded?: boolean; saved?: boolean } = {},
) {
  const scenario = ["v4", ...extra] as MailFixtureScenario[];
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const loaded = opts.loaded ?? true;
  const store = createMailStore({
    engine,
    accounts: loaded ? await engine.listAccounts() : [],
    counts: loaded ? await engine.counts() : null,
  });
  // The lab's world brings its saved searches (Fjordline, Invoices this month).
  if (opts.saved) {
    window.localStorage.setItem("moduo:mail:engine", "fixture");
    window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  }
  render(
    <SignedIn>
      <WorkspaceContext.Provider value={WORKSPACE}>
        <TooltipProvider>
          <HotkeyScope scope="email">
            <MailPage
              store={store}
              compose={createFakeCompose({ now: () => V4_NOW_MS })}
              now={() => V4_NOW_MS}
              v4={opts.v4 ?? true}
            />
          </HotkeyScope>
        </TooltipProvider>
      </WorkspaceContext.Provider>
    </SignedIn>,
  );
  await settle();
  return { store, engine };
}

/** The connect dialog reads the workspace; Mail never does here. */
const WORKSPACE = { selectedWorkspaceId: "ws-test" } as WorkspaceContextValue;

const places = () => screen.getByRole("navigation", { name: "Mail places" });
const firstRun = () => document.querySelector<HTMLElement>("[data-first-run]");
const providers = () =>
  within(screen.getByRole("group", { name: "Choose a provider" }))
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));

describe("first run (#first-run, AC65)", () => {
  it("brings your email in: the line, four providers and the Screener offered once", async () => {
    await mount(["noAccount"]);
    const page = firstRun()!;
    within(page).getByRole("heading", { name: "Bring your email into Moduo" });
    expect(page.textContent).toContain(
      "Your mail stays on your computer. Moduo links it to your tasks, calendar and contacts.",
    );
    expect(providers()).toEqual(["Gmail", "Microsoft", "iCloud", "Other (IMAP)"]);
    expect(
      screen.getAllByRole("checkbox", {
        name: "Screen new senders: mail from people you haven't written to waits until you allow it",
      }),
    ).toHaveLength(1);
    // No list header, tabs or Display over it.
    expect(screen.queryByRole("heading", { name: "Inbox" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Display" })).toBeNull();
  });

  it("the left panel lists the places without counts, and no Accounts or Saved searches", async () => {
    await mount(["noAccount"], { saved: true });
    const nav = places();
    expect(within(nav).queryByRole("region", { name: "Accounts" })).toBeNull();
    expect(within(nav).queryByRole("region", { name: "Saved searches" })).toBeNull();
    const names = within(nav)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual(["Inbox", "Set aside", "Snoozed", "Follow-ups", "Drafts", "Sent"]);
    expect(nav.querySelector('[data-slot="rail-due-dot"], [data-count-pending]')).toBeNull();
  });

  it("the right panel shows Today", async () => {
    await mount(["noAccount"]);
    expect(document.querySelector("[data-mail-panel]")?.getAttribute("data-mail-panel")).toBe(
      "today",
    );
  });

  it("the bar's New opens Connect", async () => {
    await mount(["noAccount"]);
    act(() => dispatchCreateNew());
    await settle();
    screen.getByRole("dialog", { name: "Connect an email account" });
  });

  it("Microsoft, iCloud and Other open the connect dialog on their provider", async () => {
    await mount(["noAccount"]);
    fireEvent.click(screen.getByRole("button", { name: "iCloud" }));
    await settle();
    const dialog = screen.getByRole("dialog", { name: "Connect an email account" });
    expect(within(dialog).getByRole("tab", { name: "iCloud" }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });

  it("waits for the store before it says anything (no flash for someone with accounts)", async () => {
    await mount([], { loaded: false });
    expect(firstRun()).toBeNull();
  });

  it("with the flag off, today's connect card is as it was (AC72)", async () => {
    await mount(["noAccount"], { v4: false });
    expect(firstRun()).toBeNull();
    screen.getByText("Connect your mail");
  });
});

describe("first run's sign-in (2a:first-error, 2a:first-offline)", () => {
  function renderPage(start: () => Promise<unknown>, picked: string[] = []) {
    const store = createMailStore({ engine: null, accounts: [], counts: null });
    render(
      <SignedIn>
        <V4FirstRunPage store={store} start={start} onConnect={(p) => picked.push(p)} />
      </SignedIn>,
    );
    return store;
  }

  it("Gmail starts Google's sign-in; a refusal quotes Google and offers Try again", async () => {
    let calls = 0;
    renderPage(() => {
      calls++;
      return Promise.reject(new Error(FIXTURE_REFUSAL));
    });
    fireEvent.click(screen.getByRole("button", { name: "Gmail" }));
    await settle();
    expect(calls).toBe(1);
    expect(screen.getByRole("alert").textContent).toBe(
      "Google didn't let Moduo sign in: “Access blocked by your organisation's admin.”",
    );
    const retry = screen.getByRole("button", { name: "Gmail, try again" });
    expect(retry.textContent).toContain("Try again");
    fireEvent.click(retry);
    await settle();
    expect(calls).toBe(2);
  });

  it("a sign-in that worked brings the new account in, so its first sync shows", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
    const store = createMailStore({ engine, accounts: [], counts: await engine.counts() });
    render(
      <SignedIn>
        <V4FirstRunPage store={store} start={async () => {}} />
      </SignedIn>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Gmail" }));
    await settle();
    expect(store.getState().accounts.length).toBeGreaterThan(0);
  });

  it("while Google's sign-in is open, the other providers stay pressable", async () => {
    const picked: string[] = [];
    renderPage(() => new Promise(() => {}), picked);
    fireEvent.click(screen.getByRole("button", { name: "Gmail" }));
    await settle();
    expect(screen.getByRole("button", { name: "Gmail" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "iCloud" }));
    expect(picked).toEqual(["icloud"]);
  });

  it("the other providers hand over to the connect dialog without signing in", async () => {
    const picked: string[] = [];
    let calls = 0;
    renderPage(async () => {
      calls++;
    }, picked);
    fireEvent.click(screen.getByRole("button", { name: "Microsoft" }));
    fireEvent.click(screen.getByRole("button", { name: "Other (IMAP)" }));
    expect(picked).toEqual(["outlook", "custom"]);
    expect(calls).toBe(0);
  });

  it("offline: 'Connect when you're online.' and nothing to press", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    renderPage(async () => {});
    expect(screen.getByRole("status").textContent).toBe("Connect when you're online.");
    for (const name of ["Gmail", "Microsoft", "iCloud", "Other (IMAP)"])
      expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
  });

  it("the Screener checkbox turns the Screener on for the person", async () => {
    const store = renderPage(async () => {});
    expect(store.getState().behavior.screener).toBe(false);
    fireEvent.click(screen.getByRole("checkbox"));
    await settle();
    expect(store.getState().behavior.screener).toBe(true);
  });
});

describe("first sync (#first-sync)", () => {
  it("a line with how far it has come, the rows that arrived, more on the way; places usable", async () => {
    await mount(["firstSync"]);
    const list = document.querySelector<HTMLElement>('[data-mail-pane="list"]')!;
    expect(list.textContent).toContain("Bringing in the last 90 days: 2,140 of 6,800");
    expect(within(list).getByRole("progressbar", { name: "First sync" })).toBeTruthy();
    expect(list.querySelectorAll("[data-mail-row]")).toHaveLength(3);
    // Never "clear" while it syncs; the places' counts are on their way.
    expect(list.textContent).not.toMatch(/is clear/);
    const nav = places();
    expect(nav.querySelectorAll("[data-count-pending]").length).toBeGreaterThanOrEqual(6);
    expect(within(nav).getByText("Inbox").closest("button")?.textContent).toBe("Inbox");
    fireEvent.click(within(places()).getByText("Snoozed"));
    await settle();
    screen.getByRole("heading", { name: "Snoozed" });
  });
});

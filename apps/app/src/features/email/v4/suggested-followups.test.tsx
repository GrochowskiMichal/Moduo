// Call 163: Follow-ups' Suggested, no AI. Under your own reminders, the conversations
// where you wrote last and nobody answered for 3 days; "Remind me" moves one into your
// reminders through w's picker, "Not needed" drops it for good (per person), and
// Settings → Mail → "Suggest follow-ups" hides them.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rstest } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DEFAULT_MAIL_BEHAVIOR } from "@/features/email/engine/behavior";
import { MailViewV4 } from "@/features/settings/mail/v4/mail-view-v4";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine } from "../testing/fake-engine";
import { SignedIn, TEST_PERSON } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";
import { readSuggestFollowUps, writeSuggestFollowUps } from "./suggested-followups";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 12) => {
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
  act(() => void toast.dismiss());
  cleanup();
  window.localStorage.clear();
});

async function mountFollowUps() {
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", "v4");
  const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  engine.subscribe((e) => {
    if (e.kind === "threads_changed")
      store.setState((s) => ({ threadsVersion: s.threadsVersion + 1 }));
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
  const places = screen.getByRole("navigation", { name: "Mail places" });
  fireEvent.click(within(places).getByText("Follow-ups"));
  await settle();
  return engine;
}

const suggested = () => document.querySelector<HTMLElement>("[data-followups-suggested]");
const suggestedIds = () =>
  [...document.querySelectorAll<HTMLElement>("[data-suggested-id]")].map(
    (el) => el.dataset.suggestedId,
  );
const rowIds = () =>
  [...document.querySelectorAll<HTMLElement>("[data-mail-row]")].map((r) => r.dataset.threadId);
const suggestedRow = (id: string) =>
  document.querySelector<HTMLElement>(`[data-suggested-id="${id}"]`)!;

describe("Follow-ups' Suggested (call 163)", () => {
  it("lists the two under your reminders; Remind me moves one in, Not needed drops one", async () => {
    await mountFollowUps();
    expect(rowIds()).toEqual(["v4:f1", "v4:f2"]);
    expect(within(suggested()!).getByRole("heading", { name: "Suggested" })).toBeTruthy();
    expect(suggestedIds()).toEqual(["v4:fs2", "v4:fs1"]);
    expect(suggestedRow("v4:fs1").textContent).toContain("To Marco Bellini");
    expect(suggestedRow("v4:fs2").textContent).toContain("To Oskar Lind");
    expect(suggestedRow("v4:fs2").textContent).toContain("You wrote last, no reply in 3 days");
    expect(suggestedRow("v4:fs1").textContent).toContain("You wrote last, no reply in 5 days");

    fireEvent.click(within(suggestedRow("v4:fs1")).getByRole("button", { name: "Not needed" }));
    await settle();
    expect(suggestedIds()).toEqual(["v4:fs2"]);

    fireEvent.click(within(suggestedRow("v4:fs2")).getByRole("button", { name: "Remind me" }));
    await settle();
    const picker = screen.getByRole("dialog", { name: "Remind me if no reply" });
    fireEvent.click(within(picker).getByRole("button", { name: /Tomorrow/ }));
    await settle();
    expect(rowIds()).toContain("v4:fs2");
    expect(suggested()).toBeNull();

    // Not needed is for good: Marco's stays gone after Mail opens again (a fresh fixture
    // engine has forgotten the reminder, so Kestrel's is suggested again).
    cleanup();
    await mountFollowUps();
    expect(suggestedIds()).toEqual(["v4:fs2"]);
  });

  it("shows under Follow-ups' empty line when you have no reminders of your own", async () => {
    const engine = await mountFollowUps();
    await act(async () => {
      await engine.setFollowUp!("v4:f1", null);
      await engine.setFollowUp!("v4:f2", null);
    });
    await settle();
    expect(rowIds()).toEqual([]);
    expect(document.querySelector("[data-place-empty='followups']")).toBeTruthy();
    // Sam's and Priya's, their reminders gone, are suggested too: you wrote last.
    expect(suggestedIds()).toEqual(["v4:fs2", "v4:f2", "v4:fs1", "v4:f1"]);
  });

  it("Settings → Mail → Suggest follow-ups hides them (on by default)", async () => {
    expect(readSuggestFollowUps(TEST_PERSON)).toBe(true);
    await mountFollowUps();
    expect(suggestedIds()).toEqual(["v4:fs2", "v4:fs1"]);
    act(() => writeSuggestFollowUps(TEST_PERSON, false));
    await settle();
    expect(suggested()).toBeNull();
    cleanup();

    const onChange = rstest.fn();
    render(
      <TooltipProvider>
        <MailViewV4
          loaded
          accounts={[
            {
              id: "acc-northwind",
              address: "maciej@northwind.studio",
              displayName: "Northwind Studio",
              provider: "google_workspace",
              hue: 210,
              syncState: "idle",
              backfillProgress: null,
              lastError: null,
            },
          ]}
          items={[]}
          behavior={DEFAULT_MAIL_BEHAVIOR}
          onDisplay={() => {}}
          onScreener={() => {}}
          modes={{}}
          onMode={() => {}}
          groupedNames={[]}
          templates={0}
          snippets={0}
          bookingLink={null}
          computer={null}
          onAgentsBodies={null}
          onOpen={() => {}}
          onReconnect={() => {}}
          onConnect={() => {}}
          onOpenUrl={() => {}}
          followUps={{ on: true, onChange }}
        />
      </TooltipProvider>,
    );
    const toggle = screen.getByRole("switch", { name: "Suggest follow-ups" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

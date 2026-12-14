// Call 162: "Done everything older than…" on the v4 page. The Inbox's ⋯ marks Done
// everything older than a day, a week or a month (pinned stay) in one batch with one
// Undo; after a newly connected account's first sync brings more than 500 emails, a
// quiet line offers the week, once.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { MailEngine, MailThreadRow, MailView } from "@/lib/runtime.types.mail-engine";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import {
  createFakeMailEngine,
  type FakeMailEngine,
  type MailFixtureScenario,
} from "../testing/fake-engine";
import { SignedIn } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) await tick();
};
const wait = (ms: number) => act(async () => await new Promise((r) => setTimeout(r, ms)));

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

async function mount(extra: string[] = [], before?: (engine: FakeMailEngine) => void) {
  const scenario = ["v4", ...extra] as MailFixtureScenario[];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  before?.(engine);
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  engine.subscribe((e) => {
    if (e.kind === "threads_changed")
      store.setState((s) => ({ threadsVersion: s.threadsVersion + 1 }));
    if (e.kind === "sync_status")
      store.setState((s) => ({
        accounts: s.accounts.map((a) =>
          a.id === e.accountId ? { ...a, syncState: e.state, backfillProgress: e.progress } : a,
        ),
      }));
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
  return { store, engine };
}

const WEEK = 7 * 86_400_000;
const NW_INBOX: MailView = { kind: "mailbox", mailboxId: "acc-northwind:inbox" };

async function rows(engine: MailEngine, view: MailView): Promise<MailThreadRow[]> {
  return (await engine.listThreads({ view, limit: 5000 })).rows;
}
const older = (r: MailThreadRow[], ms: number) => r.filter((x) => x.lastDateMs < V4_NOW_MS - ms);

describe("Done everything older than… (call 162)", () => {
  it("the Inbox's ⋯ marks Done what's older, pinned left, and one Undo brings all back", async () => {
    const { engine } = await mount(["zeroOffer"]);
    const inbox: MailView = { kind: "unified", role: "inbox" };
    const before = await rows(engine, inbox);
    const old = older(before, 30 * 86_400_000);
    const pinned = old.filter((r) => r.pinned);
    expect(old.length).toBeGreaterThan(pinned.length);

    fireEvent.keyDown(screen.getByRole("button", { name: "More for the Inbox" }), { key: "Enter" });
    await settle();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: /Done everything older than/ }), {
      key: "ArrowRight",
    });
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: "A month" }));
    await settle();
    const marked = old.length - pinned.length;
    expect(screen.getByText(`Marked ${marked.toLocaleString("en-US")} emails Done`)).toBeTruthy();
    const after = await rows(engine, inbox);
    expect(older(after, 30 * 86_400_000).map((r) => r.threadId)).toEqual(
      pinned.map((r) => r.threadId),
    );

    fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));
    await settle();
    expect((await rows(engine, inbox)).length).toBe(before.length);
  });

  it("offers the week once after a new account's first sync brings more than 500", async () => {
    const { engine } = await mount(["zeroOffer"]);
    expect(document.querySelector("[data-done-older-offer]")).toBeNull();
    // The scenario's first sync ends 1.5 s after load.
    await wait(1600);
    await settle();
    const offer = document.querySelector<HTMLElement>("[data-done-older-offer]");
    const boxes = await engine.listMailboxes("acc-northwind");
    const total = boxes.find((b) => b.role === "inbox")!.total;
    expect(total).toBeGreaterThan(500);
    expect(offer?.textContent).toContain(
      `Northwind Studio's Inbox has ${total.toLocaleString("en-US")} emails. Mark everything older than a week Done?`,
    );
    const due = older(await rows(engine, NW_INBOX), WEEK).filter((r) => !r.pinned).length;
    fireEvent.click(within(offer!).getByRole("button", { name: "Mark Done" }));
    await settle();
    expect(screen.getByText(`Marked ${due.toLocaleString("en-US")} emails Done`)).toBeTruthy();
    expect(document.querySelector("[data-done-older-offer]")).toBeNull();
    expect(older(await rows(engine, NW_INBOX), WEEK).filter((r) => !r.pinned)).toEqual([]);

    // Answered: it never comes back, even when the account syncs from scratch again.
    cleanup();
    const again = await mount(["zeroOffer"]);
    await wait(1600);
    await settle();
    expect(document.querySelector("[data-done-older-offer]")).toBeNull();
    expect((await rows(again.engine, NW_INBOX)).length).toBeGreaterThan(500);
  });

  it("a dismissed offer stays gone, and an account never seen syncing gets none", async () => {
    await mount(["zeroOffer"]);
    await wait(1600);
    await settle();
    const offer = document.querySelector<HTMLElement>("[data-done-older-offer]")!;
    fireEvent.click(within(offer).getByRole("button", { name: "No thanks" }));
    await settle();
    expect(document.querySelector("[data-done-older-offer]")).toBeNull();
    cleanup();
    window.localStorage.removeItem("moduo:mail:zero-offer:person-test");
    // No first sync seen on this computer: an account that was already here, however big.
    const { engine } = await mount(["zeroOffer"], (e) =>
      e.setAccountState("acc-northwind", { syncState: "idle" }),
    );
    await wait(1600);
    await settle();
    expect(document.querySelector("[data-done-older-offer]")).toBeNull();
    const boxes = await engine.listMailboxes("acc-northwind");
    expect(boxes.find((b) => b.role === "inbox")!.total).toBeGreaterThan(500);
  });
});

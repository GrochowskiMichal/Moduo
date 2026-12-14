// Call 157 with the Outbox (call 92): "Remind me if no reply" is set as the email goes
// into the queue, so taking the email back takes the reminder back too. Delete drops it
// and its Undo sets it again; Edit drops it; a failed send's Delete drops it once the
// draft is gone. The conversation's reminder is read from the engine itself.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";

import { GlobalBottomBar } from "@/components/app/global-bottom-bar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { rememberSentReminder, takeSentReminder } from "../compose/follow-up";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";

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
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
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

async function mount(extra: string[] = []) {
  const scenario = ["v4", ...extra] as MailFixtureScenario[];
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  engine.subscribe((e) => {
    if (e.kind === "threads_changed")
      store.setState((s) => ({ threadsVersion: s.threadsVersion + 1 }));
  });
  const compose = createFakeCompose({ now: () => V4_NOW_MS, scenario: scenario as never });
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage store={store} compose={compose} now={() => V4_NOW_MS} v4 />
        <GlobalBottomBar />
        <Toaster />
      </HotkeyScope>
    </TooltipProvider>,
  );
  await settle();
  return { engine, compose };
}

function press(key: string) {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true }),
    );
  });
}

const places = () => screen.getByRole("navigation", { name: "Mail places" });
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-thread-id]")];
const outboxMenu = async (item: "Edit" | "Delete") => {
  const bar = screen.getByRole("toolbar", { name: "Outbox email actions" });
  fireEvent.keyDown(within(bar).getByRole("button", { name: "More actions" }), { key: "Enter" });
  await settle();
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
  await settle(20);
};
const openFromOutbox = async (who: string) => {
  fireEvent.click(within(places()).getByText("Outbox"));
  await settle();
  fireEvent.click(rows().find((r) => r.textContent?.includes(who))!);
  await settle();
};

describe("Remind me if no reply and the Outbox (calls 157, 92)", () => {
  it("a Send later's reminder is on the conversation; Delete clears it, Undo sets it back", async () => {
    const { engine } = await mount();
    const followUp = async () => (await engine.rowsFor!(["v4:t1"]))[0]?.followUpAtMs ?? null;
    expect(await followUp()).toBeNull();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle();
    press("r");
    await settle(20);
    const composer = screen.getByRole("region", { name: /Reply/ });
    fireEvent.keyDown(composer, { key: "H", metaKey: true, shiftKey: true });
    await settle();
    const picker = screen.getByRole("dialog", { name: "Remind me if no reply" });
    fireEvent.click(within(picker).getByRole("button", { name: /Next week/ }));
    await settle();
    fireEvent.keyDown(screen.getByRole("button", { name: "Send later" }), { key: "Enter" });
    await settle();
    fireEvent.click(within(screen.getByRole("menu", { name: "Send later" })).getByText("Tomorrow"));
    await settle(20);
    const due = await followUp();
    expect(due).toBeGreaterThan(V4_NOW_MS);

    act(() => void toast.dismiss());
    await settle();
    await openFromOutbox("Ana");
    await outboxMenu("Delete");
    expect(await followUp()).toBeNull();
    const deleted = screen.getByText("Email deleted").closest("li")!;
    fireEvent.click(within(deleted).getByRole("button", { name: /^Undo/ }));
    await settle(20);
    expect(await followUp()).toBe(due);
  });

  it("Edit takes the reminder off with the email (call 157)", async () => {
    const { compose } = await mount(["outbox"]);
    const draftId = (await compose.listOutbox()).find((o) =>
      o.subject.startsWith("Re: Spring"),
    )!.draftId!;
    const calls: string[] = [];
    rememberSentReminder(draftId, {
      undo: async () => void calls.push("undo"),
      redo: async () => void calls.push("redo"),
    });
    await openFromOutbox("To Ana Ruiz");
    await outboxMenu("Edit");
    expect(calls).toEqual(["undo"]);
    expect(takeSentReminder(draftId)).toBeNull();
  });

  it("a failed send's Delete drops its reminder once the draft is gone, not on Undo", async () => {
    const { compose } = await mount(["outboxFailed"]);
    const failed = (await compose.listDrafts()).find((d) =>
      d.doc.subject.startsWith("Re: Invoice"),
    )!;
    const calls: string[] = [];
    rememberSentReminder(failed.id, {
      undo: async () => void calls.push("undo"),
      redo: async () => void calls.push("redo"),
    });
    await openFromOutbox("Marco");
    await outboxMenu("Delete");
    fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));
    await settle();
    expect(calls).toEqual([]);
    await openFromOutbox("Marco");
    await outboxMenu("Delete");
    act(() => void toast.dismiss());
    await settle(20);
    expect(calls).toEqual(["undo"]);
  });
});

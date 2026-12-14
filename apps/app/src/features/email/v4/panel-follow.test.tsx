// Call 159: with nothing open, the right panel's Contact view follows the row under the
// keyboard cursor (j/k; hover never moves it), else the row j would land on; a held j
// settles before it reads; a New email shows its first To person; the empty line stays
// only when there is nothing to follow.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { Toaster } from "sonner";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { type ContactInputs, contactState } from "./panel-card";
import { firstPerson, FOLLOW_MS, useSettledId } from "./panel-follow";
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
  cleanup();
  window.localStorage.clear();
});

async function mountV4(extra: MailFixtureScenario[] = []) {
  const scenario: MailFixtureScenario[] = ["v4", ...extra];
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", scenario.join(","));
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage store={store} compose={createFakeCompose()} now={() => V4_NOW_MS} v4 />
      </HotkeyScope>
      <Toaster />
    </TooltipProvider>,
  );
  await settle();
  return { store, engine };
}

const contact = () =>
  document.querySelector<HTMLElement>('[data-panel-view="contact"]')?.textContent ?? "";
const press = (key: string) =>
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        code: `Key${key.toUpperCase()}`,
        bubbles: true,
        cancelable: true,
      }),
    );
  });

describe("call 159: the panel follows the keyboard cursor", () => {
  it("shows the first row's sender before any move, then the cursor's row, never the hover's", async () => {
    await mountV4();
    expect(document.querySelector("[data-reader-v4]")).toBeNull();
    expect(contact()).not.toContain("Open an email");
    expect(contact()).toContain("Ana Ruiz");
    press("j");
    await settle();
    press("j");
    await wait(FOLLOW_MS + 50);
    expect(contact()).toContain("Sam Oduya");
    // Hovering another row leaves the panel on the cursor's.
    const other = document.querySelector<HTMLElement>('[data-thread-id="v4:t1"]')!;
    fireEvent.mouseEnter(other);
    fireEvent.mouseMove(other);
    await wait(FOLLOW_MS + 50);
    expect(contact()).toContain("Sam Oduya");
  });

  it("a run of j waits until it stops, then shows where it stopped", async () => {
    await mountV4();
    press("j");
    // Under a loaded test run the person's read can take a few ticks.
    await waitFor(() => expect(contact()).toContain("Ana Ruiz"));
    for (let i = 0; i < 4; i++) press("j");
    // Still the first move's person: nothing in between was read or drawn.
    expect(contact()).toContain("Ana Ruiz");
    await wait(FOLLOW_MS + 50);
    // Then the sender of the row the cursor stopped on.
    const stopped = document.querySelector<HTMLElement>("[data-cursor='true']");
    const id = stopped?.getAttribute("data-thread-id");
    expect(id).toBeTruthy();
    expect(id).not.toBe("v4:t1");
    await waitFor(() => {
      expect(contact()).not.toContain("Ana Ruiz");
      expect(contact()).toMatch(/\S+@\S+/);
    });
  });

  it("New email: a quiet line until someone is in To, then that person", async () => {
    await mountV4();
    fireEvent.keyDown(document.body, { key: "c" });
    await settle();
    expect(contact()).toContain("Add someone in To to see them here.");
    const to = screen.getByRole("textbox", { name: "To" });
    fireEvent.change(to, { target: { value: "sam@harbourbank.example," } });
    await settle();
    expect(contact()).toContain("Sam Oduya");
  });
});

describe("call 159: what the panel reads", () => {
  it("settles a run of ids: the first after a pause at once, the last once they stop", () => {
    rs.useFakeTimers();
    try {
      rs.setSystemTime(new Date(2025, 10, 25, 15, 0));
      const shown: (string | null)[] = [];
      const { result, rerender } = renderHook(
        ({ id, defer }) => {
          const s = useSettledId(id, defer);
          shown.push(s);
          return s;
        },
        { initialProps: { id: null as string | null, defer: true } },
      );
      rerender({ id: "a", defer: true });
      expect(result.current).toBe("a");
      for (const id of ["b", "c", "d", "e"]) {
        act(() => rs.advanceTimersByTime(30));
        rerender({ id, defer: true });
      }
      expect(result.current).toBe("a");
      act(() => rs.advanceTimersByTime(FOLLOW_MS));
      expect(result.current).toBe("e");
      // Only a and e were ever shown: b, c and d were never read.
      expect(new Set(shown.filter(Boolean))).toEqual(new Set(["a", "e"]));
      // An open email shows at once.
      rerender({ id: "f", defer: false });
      expect(result.current).toBe("f");
    } finally {
      rs.useRealTimers();
    }
  });

  it("an empty list keeps the line; a New email reads its first complete To person", () => {
    const idle = { state: "idle", value: null } as const;
    const base: ContactInputs = {
      threadId: null,
      sender: null,
      row: null,
      rowRead: false,
      world: { panel: { fixture: false, contactState: null } } as ContactInputs["world"],
      who: idle,
      detail: idle,
      mail: [],
      self: ["me@x.com"],
    };
    expect(contactState(base)).toEqual({ kind: "none" });
    expect(contactState({ ...base, writing: true })).toEqual({ kind: "writing" });
    const ana = { name: "Ana Ruiz", email: "ana@fjordline.example" };
    expect(contactState({ ...base, writing: true, sender: ana })).toMatchObject({
      kind: "person",
      person: { email: "ana@fjordline.example", contact: false },
    });
    expect(firstPerson("")).toBeNull();
    expect(firstPerson("ana@fjord")).toBeNull();
    expect(firstPerson("Ana Ruiz <ana@fjordline.example>, sam@harbourbank.example")).toEqual(ana);
    expect(firstPerson("sam@harbourbank.example")).toEqual({
      name: "",
      email: "sam@harbourbank.example",
    });
  });
});

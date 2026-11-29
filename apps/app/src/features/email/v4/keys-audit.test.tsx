// MV4-12b, AC68 (specs/mail-v4.md §16): every key of §16's table works in Mail v4 on the
// v4 fixture world, and Esc clears in the stated order: the selection, then the composer,
// then the panel shown over the reader, then out of Full. The table is written out here
// as the spec writes it, not read from the registry, so a key the registry lost fails.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";

import { GlobalBottomBar } from "@/components/app/global-bottom-bar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  dispatchLayoutPanelsApply,
  LAYOUT_PANELS_SET_EVENT,
  type LayoutPanelsApplyDetail,
  readPanelsMap,
  writePanelsMap,
} from "@/features/layout/panel-events";
import { setKeyMap } from "@/lib/hotkeys/preset";
import { presetMap } from "@/lib/hotkeys/presets";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine } from "../testing/fake-engine";
import { pinPlatform } from "../testing/platform";
import { SignedIn } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { MAIL_V4_KEY } from "./flag";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 8) => {
  for (let i = 0; i < n; i++) await tick();
};
function press(key: string, init: KeyboardEventInit = {}, target: Element = document.body) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

let width = 1440;
let unpin = () => {};
function onSet(event: Event) {
  const detail = (event as CustomEvent<LayoutPanelsApplyDetail>).detail;
  writePanelsMap({
    ...readPanelsMap(),
    [detail.feature]: { left: detail.left, right: detail.right },
  });
  dispatchLayoutPanelsApply(detail);
}
beforeAll(() => {
  unpin = pinPlatform("MacIntel");
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterAll(() => unpin());
beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(MAIL_V4_KEY, "1");
  width = 1440;
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => width });
  resetGroupedSendersForTest();
  resetSearchTabsForTest();
  window.addEventListener(LAYOUT_PANELS_SET_EVENT, onSet);
});
afterEach(() => {
  act(() => setKeyMap(null));
  window.removeEventListener(LAYOUT_PANELS_SET_EVENT, onSet);
  act(() => void toast.dismiss());
  cleanup();
  window.localStorage.clear();
});

async function mount() {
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
          <GlobalBottomBar />
          <Toaster />
        </HotkeyScope>
      </TooltipProvider>
    </SignedIn>,
  );
  await settle();
  return { store };
}

const row = (id: string) => document.querySelector<HTMLElement>(`[data-thread-id="${id}"]`);
/** Something is picked: a row's avatar in the list, the bar's several-selected mode, or
 *  the right panel's "1 selected". */
const picked = () =>
  !!document.querySelector(
    '[data-picked="true"], [data-mode="mail:selection"], [data-mail-panel="selection"]',
  );
const composer = () => document.querySelector<HTMLElement>("[data-composer-v4]");

/** Where a key is pressed: the list's cursor on its nth row (j from the top), or a
 *  conversation open in Full (a click opens it), or its reply open. */
type Where = { row: number } | { open: string } | { compose: string };

async function arrive(where: Where) {
  if ("row" in where) {
    for (let i = 0; i < where.row; i++) {
      press("j");
      await settle();
    }
    return;
  }
  const id = "open" in where ? where.open : where.compose;
  fireEvent.click(row(id)!);
  await settle();
  if ("compose" in where) {
    press("r");
    await settle(20);
  }
}

type KeyCase = {
  /** As §16 writes it. */
  key: string;
  /** The keydown(s): one press, or a chord's two. */
  presses: [string, KeyboardEventInit?][];
  where: Where;
  /** What it did, beyond claiming the key. */
  check?: () => void | Promise<unknown>;
};

const mod = { metaKey: true };
const T1 = { row: 1 };
const OPEN = { open: "v4:t2" };
const INVITE = { open: "v4:t3" };
const WRITE = { compose: "v4:t2" };

// §16's table and its "today's other keys stay" line.
const CASES: KeyCase[] = [
  { key: "j", presses: [["j"]], where: T1 },
  { key: "k", presses: [["k"]], where: T1 },
  { key: "↵", presses: [["Enter"]], where: T1 },
  { key: "e", presses: [["e"]], where: T1 },
  { key: "⇧E", presses: [["E", { shiftKey: true }]], where: T1 },
  { key: "s", presses: [["s"]], where: T1 },
  { key: "⇧S", presses: [["S", { shiftKey: true }]], where: T1 },
  { key: "p", presses: [["p"]], where: T1 },
  { key: "w", presses: [["w"]], where: T1 },
  { key: "t", presses: [["t"]], where: OPEN },
  { key: "n", presses: [["n"]], where: OPEN },
  { key: "l", presses: [["l"]], where: OPEN },
  { key: "@", presses: [["@", { shiftKey: true, code: "Digit2" }]], where: OPEN },
  { key: "r", presses: [["r"]], where: OPEN, check: () => expect(composer()).toBeTruthy() },
  { key: "a", presses: [["a"]], where: OPEN, check: () => expect(composer()).toBeTruthy() },
  { key: "f", presses: [["f"]], where: OPEN, check: () => expect(composer()).toBeTruthy() },
  { key: "c", presses: [["c"]], where: T1, check: () => expect(composer()).toBeTruthy() },
  { key: "⌘N", presses: [["n", mod]], where: T1, check: () => expect(composer()).toBeTruthy() },
  {
    key: "x",
    presses: [["x"]],
    where: T1,
    check: () => expect(picked()).toBe(true),
  },
  { key: "]", presses: [["]"]], where: T1 },
  { key: "[", presses: [["["]], where: T1 },
  { key: "⇧C", presses: [["C", { shiftKey: true }]], where: OPEN },
  { key: "⇧D", presses: [["D", { shiftKey: true }]], where: OPEN },
  { key: "⌘P", presses: [["p", mod]], where: OPEN },
  { key: "y", presses: [["y"]], where: INVITE },
  { key: "⇧Y", presses: [["Y", { shiftKey: true }]], where: INVITE },
  { key: "⇧N", presses: [["N", { shiftKey: true }]], where: INVITE },
  ...["1", "2", "3", "4", "5", "0"].map((d): KeyCase => ({
    key: `⌥${d}`,
    presses: [[d, { altKey: true, code: `Digit${d}` }]],
    where: T1,
  })),
  ...["h", "r", "i", "f", "s", "a", "t", "d"].map((k): KeyCase => ({
    key: `g ${k}`,
    presses: [["g"], [k]],
    where: T1,
  })),
  { key: "/", presses: [["/", { code: "Slash" }]], where: T1 },
  {
    key: "?",
    presses: [["?", { shiftKey: true, code: "Slash" }]],
    where: T1,
    check: () => screen.findByText("Preset: Moduo"),
  },
  // Today's other keys.
  { key: "m", presses: [["m"]], where: T1 },
  { key: "u", presses: [["u"]], where: T1 },
  { key: "o", presses: [["o"]], where: OPEN },
  { key: "#", presses: [["#", { shiftKey: true, code: "Digit3" }]], where: T1 },
  { key: "⌫", presses: [["Backspace"]], where: T1 },
  { key: "⇧J", presses: [["J", { shiftKey: true }]], where: T1 },
  { key: "⇧K", presses: [["K", { shiftKey: true }]], where: { row: 2 } },
  { key: "⌘A", presses: [["a", mod]], where: T1 },
  { key: "F6", presses: [["F6"]], where: T1 },
  // z and ⌘Z after a Done.
  { key: "z", presses: [["e"], ["z"]], where: T1 },
  { key: "⌘Z", presses: [["e"], ["z", mod]], where: T1 },
];

// The composer's own keys (its editor handles them, not the registry).
const COMPOSER_CASES: { key: string; init: KeyboardEventInit & { key: string } }[] = [
  { key: "⌘↵", init: { key: "Enter", ...mod } },
  { key: "⌘⇧↵", init: { key: "Enter", shiftKey: true, ...mod } },
  { key: "⌘⇧L", init: { key: "l", shiftKey: true, ...mod } },
  { key: "⌘⇧D", init: { key: "d", shiftKey: true, ...mod } },
  { key: "⌘;", init: { key: ";", ...mod } },
];

describe("every key of §16 works in Mail v4 (AC68)", () => {
  for (const c of CASES) {
    it(`${c.key}`, async () => {
      await mount();
      await arrive(c.where);
      let last: KeyboardEvent | null = null;
      for (const [key, init] of c.presses) {
        last = press(key, init);
        await settle();
      }
      expect(last?.defaultPrevented).toBe(true);
      await c.check?.();
    });
  }

  for (const c of COMPOSER_CASES) {
    it(`${c.key} in the composer`, async () => {
      await mount();
      await arrive(WRITE);
      const box = composer()!;
      expect(box).toBeTruthy();
      const claimed = !fireEvent.keyDown(box, c.init);
      expect(claimed).toBe(true);
    });
  }
});

describe("Esc clears in §16's order", () => {
  it("the selection, then the composer, then the panel over the reader, then out of Full", async () => {
    width = 1100;
    const { store } = await mount();
    // Full with t2 open, its reply open, Contact over the reader, then t2 picked (x). A
    // reply drops the picks it was given, so x comes last; one pick shows nothing in Full,
    // so the first Esc is seen by what it leaves alone.
    await arrive(WRITE);
    expect(composer()).toBeTruthy();
    press("1", { altKey: true, code: "Digit1" });
    await settle();
    expect(store.getState().panel).toBe("contact");
    expect(
      document.querySelector('aside[data-side="right"][data-rail-mode="overlay"]'),
    ).toBeTruthy();
    expect(press("x").defaultPrevented).toBe(true);
    await settle();
    const readerOpen = () => !row("v4:t1");

    // 1. The selection: the composer, the panel and the open email all stay.
    expect(press("Escape").defaultPrevented).toBe(true);
    await settle(20);
    expect(composer()).toBeTruthy();
    expect(store.getState().panel).toBe("contact");
    expect(readerOpen()).toBe(true);

    // 2. The composer.
    press("Escape");
    await settle(20);
    expect(composer()).toBeNull();
    expect(store.getState().panel).toBe("contact");
    expect(readerOpen()).toBe(true);

    // 3. The panel over the reader.
    press("Escape");
    await settle();
    expect(store.getState().panel).toBeNull();
    expect(readerOpen()).toBe(true);

    // 4. Out of Full: the list, with nothing picked.
    press("Escape");
    await settle();
    expect(readerOpen()).toBe(false);
    expect(row("v4:t2")?.querySelector('[data-picked="true"]') ?? null).toBeNull();
  });
});

describe("a preset on the fixture (AC63)", () => {
  it("Superhuman / Gmail: h snoozes, s pins, and the reader's toolbar names h", async () => {
    act(() => setKeyMap(presetMap("superhuman")));
    await mount();
    await arrive(OPEN);
    expect(document.querySelector('[title="Snooze (h)"]')).toBeTruthy();
    expect(document.querySelector('[title="Snooze (s)"]')).toBeNull();
    expect(press("h").defaultPrevented).toBe(true);
    await settle();
    press("Escape");
    await settle();
    expect(press("s").defaultPrevented).toBe(true);
  });
});

describe("Mail's hints under a preset", () => {
  /** The key cap beside each of a bar row's buttons. */
  const capsOf = (mode: string) =>
    Object.fromEntries(
      [...document.querySelectorAll(`[data-mode="${mode}"] button`)].map((b) => [
        b.firstChild?.textContent ?? "",
        b.querySelector("kbd")?.textContent ?? null,
      ]),
    );

  it("the several-selected row names Superhuman's keys", async () => {
    act(() => setKeyMap(presetMap("superhuman")));
    await mount();
    for (const k of ["j", "x", "j", "x"]) {
      press(k);
      await settle();
    }
    expect(capsOf("mail:selection")).toMatchObject({ Done: "E", Snooze: "H", Move: "V" });
  });

  it("Set aside's row names Spark's keys (Skip →)", async () => {
    act(() => setKeyMap(presetMap("spark")));
    await mount();
    press("g");
    press("h");
    await settle();
    fireEvent.click(document.querySelector("[data-aside-card]")!);
    await settle();
    expect(capsOf("mail:set-aside")).toMatchObject({ Skip: "→", Done: "E", Snooze: "S" });
  });
});

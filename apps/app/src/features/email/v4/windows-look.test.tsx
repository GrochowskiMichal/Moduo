// MV4-13: Mail v4 on Windows (specs/mail-v4.md §15, §16, AC67; #windows, #windows-draft):
// every key reads Ctrl, Alt and Shift where a Mac reads ⌘, ⌥ and ⇧, the popped-out draft
// is an ordinary window, and closing the last window asks the quit question when an
// email is scheduled within a day.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";

import { GlobalBottomBar } from "@/components/app/global-bottom-bar";
import { requestWindowClose, WINDOW_CLOSE_REQUEST } from "@/components/app/window-buttons";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { mailLegend } from "../keys";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { pinPlatform } from "../testing/platform";
import { SignedIn } from "../testing/signed-in";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailLegendDialog } from "../ui/mail-legend-dialog";
import { MailPage } from "../ui/mail-page";
import { MAIL_V4_KEY } from "./flag";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { keyText } from "./keys-platform";
import { buildOutbox } from "./outbox-model";
import { resetSearchTabsForTest } from "./saved-tabs";
import { useV4QuitGuard } from "./use-v4-outbox";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 8) => {
  for (let i = 0; i < n; i++) await tick();
};
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
    );
  });

let unpin = () => {};
beforeAll(() => {
  unpin = pinPlatform("Win32");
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
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 1440 });
  resetGroupedSendersForTest();
  resetSearchTabsForTest();
});
afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
  window.localStorage.clear();
});

async function mount(extra: MailFixtureScenario[] = []) {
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
  return { store, engine };
}

/** Every Mac glyph on screen: in text, tooltips and spoken names. */
function macGlyphs(): string[] {
  const found: string[] = [];
  const glyph = /[⌘⌥⇧]/;
  const text = document.body.textContent ?? "";
  for (const m of text.matchAll(/.{0,20}[⌘⌥⇧].{0,8}/g)) found.push(`text: ${m[0]}`);
  for (const el of document.body.querySelectorAll("*")) {
    for (const attr of ["title", "aria-label", "data-key-hint"]) {
      const v = el.getAttribute(attr);
      if (v && glyph.test(v)) found.push(`${attr}: ${v}`);
    }
  }
  return found;
}

describe("keys on Windows (AC67)", () => {
  it("keyText turns ⌘ ⌥ ⇧ into Ctrl, Alt and Shift, and leaves a Mac's glyphs alone", () => {
    expect(keyText("⌘⇧D", false)).toBe("Ctrl+Shift+D");
    expect(keyText("⌥1–⌥5", false)).toBe("Alt+1–Alt+5");
    expect(keyText("z or ⌘Z", false)).toBe("z or Ctrl+Z");
    expect(keyText("⌘↵", false)).toBe("Ctrl+↵");
    expect(keyText("Ctrl+⇧E", false)).toBe("Ctrl+Shift+E");
    expect(keyText("⇧", false)).toBe("Shift");
    expect(keyText("⌘⇧D", true)).toBe("⌘⇧D");
  });

  it("the list, its hover actions, the reader, its ⋯ menu, the composer, a toast and the ? sheet read words", async () => {
    await mount();
    // The list with every row's hover actions in the DOM.
    expect(macGlyphs()).toEqual([]);
    fireEvent.mouseEnter(document.querySelector('[data-thread-id="v4:t1"]')!);
    expect(
      document
        .querySelector('[data-thread-id="v4:t1"] [data-row-action="Set aside"]')
        ?.getAttribute("title"),
    ).toBe("Set aside (Shift+S)");
    // The reader and its ⋯ menu.
    fireEvent.click(document.querySelector('[data-thread-id="v4:t2"]')!);
    await settle();
    press("Enter");
    await settle();
    const more = screen.getByRole("button", { name: "More actions" });
    fireEvent.keyDown(more, { key: "Enter" });
    await settle();
    const items = screen.getAllByRole("menuitem").map((i) => i.textContent);
    expect(items).toContain("ScheduleShift+C");
    expect(items).toContain("Print or Save as PDFCtrl+P");
    expect(macGlyphs()).toEqual([]);
    press("Escape");
    await settle();
    // The composer.
    press("r");
    await settle(20);
    expect(screen.getByRole("button", { name: /^SendCtrl\+↵$/ })).toBeTruthy();
    expect(macGlyphs()).toEqual([]);
  });

  it("the bar's several-selected row and Done's toast read words", async () => {
    await mount();
    press("j");
    await settle();
    press("x");
    await settle();
    press("j");
    await settle();
    press("x");
    await settle();
    expect(document.querySelectorAll('[data-avatar][data-picked="true"]')).toHaveLength(2);
    expect(document.querySelector('[data-mode="mail:selection"]')).toBeTruthy();
    expect(macGlyphs()).toEqual([]);
    press("Escape");
    await settle();
    press("e");
    await settle();
    const t = document.querySelector("[data-sonner-toast]");
    expect(t?.textContent).toContain("Ctrl+Z");
    expect(macGlyphs()).toEqual([]);
  });

  it("Set aside's page and its mode row read words", async () => {
    await mount();
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Mail places" })).getByText("Set aside"),
    );
    await settle();
    fireEvent.click(document.querySelector("[data-aside-card]")!);
    await settle();
    expect(document.querySelector('[data-mode="mail:set-aside"]')).toBeTruthy();
    expect(macGlyphs()).toEqual([]);
  });
});

describe("the ? sheet on Windows", () => {
  it("reads Ctrl, Alt and Shift in Mail v4, and today's sheet is as it was (AC72)", async () => {
    window.localStorage.setItem(MAIL_V4_KEY, "1");
    const v4 = render(<MailLegendDialog open onOpenChange={() => {}} />);
    // Mail v4's sheet is its own chunk (MV4-12b).
    expect((await screen.findAllByText(/^(Ctrl|Alt|Shift)\+/)).length).toBeGreaterThan(0);
    expect(macGlyphs()).toEqual([]);
    v4.unmount();
    window.localStorage.removeItem(MAIL_V4_KEY);
    render(<MailLegendDialog open onOpenChange={() => {}} />);
    const today = mailLegend(false, false).flatMap((g) => g.rows.flatMap((r) => r.keys));
    expect(today.some((k) => k.includes("⇧"))).toBe(true);
    expect(macGlyphs().length).toBeGreaterThan(0);
  });
});

describe("the popped-out draft on Windows (#windows-draft)", () => {
  it("is an ordinary window: the title at the left, minimize, maximize and close at the right", async () => {
    await mount();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle();
    press("r");
    await settle(20);
    fireEvent.keyDown(document.querySelector('[data-composer-v4="inline"]')!, {
      key: "d",
      ctrlKey: true,
      shiftKey: true,
    });
    await settle(20);
    const win = document.querySelector<HTMLElement>("[data-popped-draft]")!;
    expect(win.dataset.windowLook).toBe("windows");
    const buttons = win.querySelector("[data-window-buttons]")!;
    expect(buttons.querySelectorAll("button")).toHaveLength(3);
    within(win).getByRole("button", { name: "Close (keeps the draft in Drafts)" });
    expect(within(win).getByRole("button", { name: /Put back/ }).textContent).toContain(
      "Ctrl+Shift+D",
    );
    expect(macGlyphs()).toEqual([]);
  });
});

function QuitOnClose({ atMs }: { atMs: number }) {
  const entries = buildOutbox(
    [
      {
        id: "o2",
        accountId: "acc-northwind",
        draftId: null,
        subject: "Re: Invoice 2026-114 for the Fjordline shoot",
        to: ["Marco Bellini <marco@bellini.photo>"],
        state: "scheduled",
        attempts: 0,
        lastError: null,
        notBeforeMs: atMs,
        scheduledForMs: atMs,
      },
    ],
    new Map(),
    [],
    V4_NOW_MS,
  );
  return useV4QuitGuard(true, entries, V4_NOW_MS, true).dialog;
}

describe("closing the last window counts as quitting (§6, AC67)", () => {
  const HOUR = 3_600_000;

  it("asks the quit question when an email is due within a day; Keep open keeps it", async () => {
    render(<QuitOnClose atMs={V4_NOW_MS + 12 * HOUR} />);
    let closed = true;
    const seen = (e: Event) => {
      closed = !e.defaultPrevented;
    };
    window.addEventListener(WINDOW_CLOSE_REQUEST, seen);
    await act(() => requestWindowClose());
    window.removeEventListener(WINDOW_CLOSE_REQUEST, seen);
    await settle();
    expect(closed).toBe(false);
    const dialog = screen.getByRole("alertdialog", { name: "Quit Moduo?" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Keep open/ }));
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("closes without asking when nothing is due within a day", async () => {
    render(<QuitOnClose atMs={V4_NOW_MS + 30 * HOUR} />);
    let closed = false;
    const seen = (e: Event) => {
      closed = !e.defaultPrevented;
    };
    window.addEventListener(WINDOW_CLOSE_REQUEST, seen);
    await act(() => requestWindowClose());
    window.removeEventListener(WINDOW_CLOSE_REQUEST, seen);
    await settle();
    expect(closed).toBe(true);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

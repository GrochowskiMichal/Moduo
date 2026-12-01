// MV4-1: Mail's frame and left panel on the shared shell, behind `moduo:mail:v4`.
// Flag off is today's Mail (mail-page.test.tsx and mail-shell.test.tsx pin it);
// these pin what the flag turns on.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { useSyncExternalStore } from "react";

import { dispatchCreateNew } from "@/components/app/create-events";
import { requestModuleSearch } from "@/components/app/search-events";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  dispatchLayoutPanelsApply,
  LAYOUT_PANELS_SET_EVENT,
  type LayoutPanelsApplyDetail,
  readFeaturePanelState,
  readPanelsMap,
  writePanelsMap,
} from "@/features/layout/panel-events";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { toggleMailPanel } from "../panels/side-panel";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine } from "../testing/fake-engine";
import { FIXTURE_NOW_MS, generateFixture } from "../testing/fixture";
import { MailPage } from "../ui/mail-page";
import { validateEmailSearch } from "../url-search";
import {
  applyMailV4Param,
  deviceSwitchAllowed,
  MAIL_V4_KEY,
  onMailV4,
  parseMailV4Param,
  readMailV4,
  useMailV4,
} from "./flag";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

// The frame is drawn for a wide window; below 1200 px the right card floats (46 a).
let width = 1440;
function setWidth(w: number) {
  width = w;
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => width });
}

// The shared shell's resizable panels measure themselves; jsdom has no layout.
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
beforeEach(() => {
  window.localStorage.clear();
  setWidth(1440);
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("the moduo:mail:v4 flag", () => {
  it("is off by default", () => {
    expect(readMailV4()).toBe(false);
  });

  it("is the person's flag in production: the device switch counts only elsewhere (SF-7)", () => {
    expect(deviceSwitchAllowed("production")).toBe(false);
    expect(deviceSwitchAllowed("staging")).toBe(true);
    expect(deviceSwitchAllowed("development")).toBe(true);
  });

  it("?mailv4=1 sets it and ?mailv4=0 clears it", () => {
    applyMailV4Param("1");
    expect(window.localStorage.getItem(MAIL_V4_KEY)).toBe("1");
    expect(readMailV4()).toBe(true);
    applyMailV4Param(undefined);
    expect(readMailV4()).toBe(true);
    applyMailV4Param("0");
    expect(window.localStorage.getItem(MAIL_V4_KEY)).toBeNull();
    expect(readMailV4()).toBe(false);
  });

  it("tells the app when a param turns it off mid-session (the keyboard preset follows)", async () => {
    applyMailV4Param("1");
    function Probe() {
      return <i data-on={String(useSyncExternalStore(onMailV4, readMailV4))} />;
    }
    const { container } = render(<Probe />);
    expect(container.querySelector("i")?.getAttribute("data-on")).toBe("true");
    applyMailV4Param("0");
    await tick();
    expect(container.querySelector("i")?.getAttribute("data-on")).toBe("false");
  });

  it("reads the router's parsed values (1 arrives as a number)", () => {
    expect(parseMailV4Param(1)).toBe("1");
    expect(parseMailV4Param("1")).toBe("1");
    expect(parseMailV4Param(0)).toBe("0");
    expect(parseMailV4Param("yes")).toBeUndefined();
    expect(validateEmailSearch({ mailv4: 1 })).toEqual({ mailv4: "1" });
    expect(validateEmailSearch({ thread: "t1", mailv4: 0 })).toEqual({
      thread: "t1",
      mailv4: "0",
    });
    expect(validateEmailSearch({ mailv4: "maybe" })).toEqual({});
  });

  it("useMailV4 follows the flag when it arrives after Mail opened", async () => {
    const { result } = renderHook(() => useMailV4());
    expect(result.current).toBe(false);
    window.localStorage.setItem(MAIL_V4_KEY, "1");
    await act(async () => dispatchEvent(new Event(MAIL_V4_KEY)));
    expect(result.current).toBe(true);
  });

  it("useMailV4 applies ?mailv4=1 before it reads, once per mount", () => {
    const { result } = renderHook(() => useMailV4("1"));
    expect(result.current).toBe(true);
    expect(window.localStorage.getItem(MAIL_V4_KEY)).toBe("1");
    const off = renderHook(() => useMailV4("0"));
    expect(off.result.current).toBe(false);
    expect(readMailV4()).toBe(false);
  });
});

async function mountMail(opts: { v4?: boolean; screener?: boolean; panelClosed?: boolean } = {}) {
  const engine = createFakeMailEngine({
    fixture: generateFixture({ messages: 200 }),
    now: () => FIXTURE_NOW_MS,
  });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  if (opts.screener) {
    store.setState((s) => ({ behavior: { ...s.behavior, screener: true } }));
  }
  if (opts.panelClosed) store.setState({ panel: null });
  const ui = render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage
          store={store}
          compose={createFakeCompose()}
          now={() => FIXTURE_NOW_MS}
          v4={opts.v4}
        />
      </HotkeyScope>
    </TooltipProvider>,
  );
  await tick();
  await tick();
  return { ui, store };
}

const card = (side: "left" | "right") =>
  document.querySelector<HTMLElement>(`aside[data-side="${side}"]`);
const places = () => screen.getByRole("navigation", { name: "Mail places" });
const footer = () =>
  screen.getByRole("navigation", { name: "Archived, deleted, spam and recently seen" });

describe("flag off: today's Mail", () => {
  it("keeps its own rail, title row and hint line, and no shell cards", async () => {
    const { ui } = await mountMail();
    expect(card("left")).toBeNull();
    expect(ui.container.querySelector("main")).toBeNull();
    screen.getByRole("navigation", { name: "Mail folders" });
    screen.getByRole("button", { name: "Mail settings" });
    screen.getByRole("button", { name: /New message/ });
    expect(ui.container.querySelector('[data-slot="mail-hint-line"]')).toBeTruthy();
  });
});

describe("flag on: the frame (MV4-1)", () => {
  it("renders three cards: left panel, the list (Full: the email opens in its place), right panel", async () => {
    await mountMail({ v4: true });
    const left = card("left");
    const right = card("right");
    expect(left).toBeTruthy();
    expect(right).toBeTruthy();
    const main = document.querySelector("main");
    expect(main).toBeTruthy();
    // F6's panes, one or two per card.
    expect(left!.querySelector('[data-mail-pane="rail"]')).toBeTruthy();
    expect(main!.querySelector('[data-mail-pane="list"]')).toBeTruthy();
    // Full is a new person's layout (MV4-2): no reader beside the list until one opens.
    expect(main!.querySelector('[data-mail-pane="reader"]')).toBeNull();
    expect(right!.querySelector("[data-mail-panel]")).toBeTruthy();
    // The right card keeps its title-row view switcher, on Contact first (MV4-5, §8).
    within(right!).getByRole("button", { name: "Panel view: Contact" });
  });

  it("has no title row, cog, sync, New message, search, connect or hint line", async () => {
    const { ui } = await mountMail({ v4: true });
    expect(screen.queryByRole("navigation", { name: "Mail folders" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Mail" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mail settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sync now" })).toBeNull();
    expect(screen.queryByRole("button", { name: /New message/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Connect account/ })).toBeNull();
    // "+" makes a tab from a saved search (MV4-2); no button searches.
    expect(screen.queryByRole("button", { name: /^search/i })).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(ui.container.querySelector('[data-slot="mail-hint-line"]')).toBeNull();
  });

  it("lists the places in order, then Accounts, with no Subscriptions or Attachments", async () => {
    await mountMail({ v4: true });
    const rows = [...places().querySelectorAll('[data-slot="nav-row-label"]')].map(
      (el) => el.textContent,
    );
    expect(rows.slice(0, 5)).toEqual(["Inbox", "Snoozed", "Follow-ups", "Drafts", "Sent"]);
    expect(rows).not.toContain("Subscriptions");
    expect(rows).not.toContain("Attachments");
    expect(rows).not.toContain("Archive");
    expect(rows).not.toContain("Outbox");
    within(places()).getByText("Accounts");
    // Each account's folders start folded.
    for (const twist of within(places()).getAllByRole("button", { name: /^Show folders for / }))
      expect(twist.getAttribute("aria-expanded")).toBe("false");
    // Inbox is where Mail opens.
    const inbox = within(places()).getByRole("button", { name: /^Inbox/ });
    expect(inbox.getAttribute("aria-current")).toBe("page");
  });

  it("shows New senders after Inbox only while the Screener is on", async () => {
    await mountMail({ v4: true, screener: true });
    const rows = [...places().querySelectorAll('[data-slot="nav-row-label"]')].map(
      (el) => el.textContent,
    );
    expect(rows.slice(0, 2)).toEqual(["Inbox", "New senders"]);
  });

  it("puts Archived, Deleted, Spam and Recently seen in the footer; a click goes there and marks it", async () => {
    const { ui } = await mountMail({ v4: true });
    const items = within(footer()).getAllByRole("button");
    expect(items.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Archived",
      "Deleted",
      "Spam",
      "Recently seen",
    ]);
    const archived = within(footer()).getByRole("button", { name: "Archived" });
    expect(archived.getAttribute("aria-current")).toBeNull();
    fireEvent.click(archived);
    await tick();
    await tick();
    expect(archived.getAttribute("aria-current")).toBe("page");
    expect(
      within(places())
        .getByRole("button", { name: /^Inbox/ })
        .getAttribute("aria-current"),
    ).toBeNull();
    // The list says where you are.
    within(ui.container.querySelector<HTMLElement>('[data-mail-pane="list"]')!).getByRole(
      "heading",
      { name: "Archive" },
    );
    // Another footer place takes the mark.
    fireEvent.click(within(footer()).getByRole("button", { name: "Deleted" }));
    await tick();
    expect(archived.getAttribute("aria-current")).toBeNull();
    expect(
      within(footer()).getByRole("button", { name: "Deleted" }).getAttribute("aria-current"),
    ).toBe("page");
  });

  it("F6 walks the three cards: left panel, list, right panel (Full, nothing open)", async () => {
    await mountMail({ v4: true });
    const f6 = () =>
      act(() => {
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "F6", code: "F6", bubbles: true, cancelable: true }),
        );
      });
    const inCard = () => {
      const at = document.activeElement;
      if (card("left")?.contains(at)) return "left";
      if (document.querySelector('[data-mail-pane="list"]')?.contains(at)) return "list";
      if (document.querySelector('[data-mail-pane="reader"]')?.contains(at)) return "reader";
      if (card("right")?.contains(at)) return "right";
      return null;
    };
    const seen: Array<string | null> = [];
    for (let i = 0; i < 4; i++) {
      f6();
      seen.push(inCard());
    }
    expect(seen).toEqual(["left", "list", "right", "left"]);
  });

  it("uses no middle dot in the left panel", async () => {
    await mountMail({ v4: true });
    expect(card("left")!.textContent).not.toContain("·");
  });
});

describe("flag on: the bottom bar and the panel switches", () => {
  it("New writes a new email; Search opens Mail's search", async () => {
    await mountMail({ v4: true });
    let opened: unknown = null;
    const onOpen = (e: Event) => (opened = (e as CustomEvent).detail);
    window.addEventListener("moduo:palette:open", onOpen);
    try {
      // MV4-8: Mail's own search in the list header, not ⌘K's Email group.
      act(() => void expect(requestModuleSearch()).toBe(true));
      await tick();
      expect(opened).toBeNull();
      screen.getByRole("combobox", { name: "Search mail" });
    } finally {
      window.removeEventListener("moduo:palette:open", onOpen);
    }
    act(() => dispatchCreateNew());
    await tick();
    await tick();
    screen.getByRole("textbox", { name: /Subject/i });
  });

  it("flag off leaves the bar's Search and New alone", async () => {
    await mountMail();
    expect(requestModuleSearch()).toBe(false);
  });

  it("a new email being written survives either card opening or closing", async () => {
    const { store } = await mountMail({ v4: true });
    act(() => dispatchCreateNew());
    await tick();
    await tick();
    fireEvent.change(screen.getByRole("textbox", { name: /Subject/i }), {
      target: { value: "Still here" },
    });
    // The shell re-keys its panels when a side opens or closes.
    act(() => toggleMailPanel(store));
    await tick();
    expect(card("right")).toBeNull();
    screen.getByDisplayValue("Still here");
    act(() => dispatchLayoutPanelsApply({ feature: "email", left: false, right: false }));
    await tick();
    expect(card("left")).toBeNull();
    screen.getByDisplayValue("Still here");
  });

  it("⌥0 (Mail's switch) and the bar's chevron each hide and show the right card", async () => {
    const { store } = await mountMail({ v4: true });
    expect(card("right")).toBeTruthy();
    act(() => toggleMailPanel(store));
    await tick();
    expect(card("right")).toBeNull();
    act(() => toggleMailPanel(store));
    await tick();
    expect(card("right")).toBeTruthy();
    // The chevron: the chrome broadcasts the new panel state.
    act(() => dispatchLayoutPanelsApply({ feature: "email", left: true, right: false }));
    await tick();
    expect(store.getState().panel).toBeNull();
    expect(card("right")).toBeNull();
    act(() => dispatchLayoutPanelsApply({ feature: "email", left: true, right: true }));
    await tick();
    // It comes back with the view it had: Contact, the view v4's panel opens on.
    expect(store.getState().panel).toBe("contact");
    expect(card("right")).toBeTruthy();
  });
});

describe("flag on: a window under 1200 px (call 46 a)", () => {
  // The app chrome's part: a SET is stored, then applied (app-chrome.tsx).
  function onSet(event: Event) {
    const detail = (event as CustomEvent<LayoutPanelsApplyDetail>).detail;
    writePanelsMap({
      ...readPanelsMap(),
      [detail.feature]: { left: detail.left, right: detail.right },
    });
    dispatchLayoutPanelsApply(detail);
  }
  beforeEach(() => window.addEventListener(LAYOUT_PANELS_SET_EVENT, onSet));
  afterEach(() => window.removeEventListener(LAYOUT_PANELS_SET_EVENT, onSet));

  const barToggle = () => {
    const cur = readFeaturePanelState("email");
    act(() => {
      window.dispatchEvent(
        new CustomEvent(LAYOUT_PANELS_SET_EVENT, {
          detail: { feature: "email", left: cur.left, right: !cur.right },
        }),
      );
    });
  };

  it("hides the right card at mount and keeps the person's setting", async () => {
    // Either way Mail's own panel starts: its follow of the shell isn't read as a move.
    for (const panelClosed of [false, true]) {
      window.localStorage.clear();
      writePanelsMap({ ...readPanelsMap(), email: { left: true, right: true } });
      setWidth(1100);
      const { store, ui } = await mountMail({ v4: true, panelClosed });
      await tick();
      expect(card("right")).toBeNull();
      expect(card("left")).toBeTruthy();
      expect(store.getState().panel).toBeNull();
      expect(readFeaturePanelState("email").right).toBe(false);
      expect(window.localStorage.getItem("moduo:panels-right-wide:v1:email")).toBe("1");
      ui.unmount();
    }
  });

  it("the bar's toggle and ⌥0 each show it over the reader; widening restores it", async () => {
    writePanelsMap({ ...readPanelsMap(), email: { left: true, right: true } });
    setWidth(1100);
    const { store } = await mountMail({ v4: true });
    await tick();
    barToggle();
    await tick();
    expect(card("right")?.dataset.railMode).toBe("overlay");
    expect(store.getState().panel).not.toBeNull();
    act(() => toggleMailPanel(store));
    await tick();
    expect(card("right")).toBeNull();
    act(() => toggleMailPanel(store));
    await tick();
    expect(card("right")?.dataset.railMode).toBe("overlay");
    act(() => {
      setWidth(1440);
      window.dispatchEvent(new Event("resize"));
    });
    await tick();
    expect(card("right")?.dataset.railMode).toBe("full");
  });

  it("⌥1 shows Contact over the reader and Esc closes it first (§16's Esc order)", async () => {
    writePanelsMap({ ...readPanelsMap(), email: { left: true, right: true } });
    setWidth(1100);
    const { store } = await mountMail({ v4: true });
    await tick();
    const keydown = (key: string, init: KeyboardEventInit = {}) =>
      act(() => {
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
        );
      });
    keydown("1", { code: "Digit1", altKey: true });
    await tick();
    expect(card("right")?.dataset.railMode).toBe("overlay");
    expect(store.getState().panel).toBe("contact");
    keydown("Escape", { code: "Escape" });
    await tick();
    expect(card("right")).toBeNull();
    expect(store.getState().panel).toBeNull();
  });
});

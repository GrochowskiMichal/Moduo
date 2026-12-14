// MV4-6: Set aside and the modes on the page (specs/mail-v4.md §7, §11; AC39–AC41,
// AC56, AC57, AC72). ⇧S takes an email out of the inbox; g h opens the page with every
// reply box open; selecting a card (never before) turns on the bar's mode; Send & next
// sends with Done and moves on; the toast is one, comma-joined, and leaves after Undo.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { $createParagraphNode, $createTextNode, $getRoot, type LexicalEditor } from "lexical";
import { toast } from "sonner";

import { GlobalBottomBar } from "@/components/app/global-bottom-bar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";

import { mailLegend, mailPaletteActions, V4_SET_ASIDE_KEYS } from "../keys";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { triageToastLabel } from "../ui/hint-line";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";
import { setAsideWhen } from "./set-aside-page";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) await tick();
};

function press(key: string, init: KeyboardEventInit = {}) {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }),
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

async function mount(opts: { v4?: boolean; extra?: string[]; noVerb?: boolean } = {}) {
  const v4 = opts.v4 ?? true;
  const scenario = ["v4", ...(opts.extra ?? [])] as MailFixtureScenario[];
  const engine = createFakeMailEngine({ scenario, now: () => V4_NOW_MS });
  // The real engine hasn't the verb yet.
  if (opts.noVerb) delete engine.setAside;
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
        <MailPage store={store} compose={compose} now={() => V4_NOW_MS} v4={v4} />
        <GlobalBottomBar />
        <Toaster />
      </HotkeyScope>
    </TooltipProvider>,
  );
  await settle();
  return { store, engine, compose };
}

const ids = async (engine: ReturnType<typeof createFakeMailEngine>, kind: "set_aside") =>
  (await engine.listThreads({ view: { kind }, limit: 100 })).rows.map((r) => r.threadId);
const places = () => screen.getByRole("navigation", { name: "Mail places" });
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-aside-card]")];
const modeRow = () => document.querySelector<HTMLElement>('[data-mode="mail:set-aside"]');

/** The open reply box's editor becomes one line, as if typed. */
async function typeInBox(text: string) {
  const root = document.querySelector(
    '[data-composer-v4="aside"] [data-composer-body]',
  ) as unknown as {
    __lexicalEditor: LexicalEditor;
  };
  await act(async () => {
    root.__lexicalEditor.update(
      () => {
        const p = $createParagraphNode();
        const t = $createTextNode(text);
        p.append(t);
        $getRoot().clear().append(p);
        t.select();
      },
      { discrete: true },
    );
  });
  await settle(20);
}

async function openSetAside() {
  fireEvent.click(within(places()).getByText("Set aside"));
  await settle();
}

describe("Set aside (MV4-6)", () => {
  it("the left panel lists it after Inbox with its count; g h opens it (AC39)", async () => {
    await mount();
    const row = within(places()).getByText("Set aside").closest("button, a, [role]")!;
    // The places' counts are their own read, which can land after the list's.
    await waitFor(() => expect(row.textContent).toContain("3"));
    press("g");
    press("h");
    await settle();
    expect(screen.getByRole("heading", { name: "Set aside" })).toBeTruthy();
    expect(cards()).toHaveLength(3);
  });

  it("⇧S takes the open email out of the inbox, with a toast and Undo (AC39, AC57)", async () => {
    const { engine } = await mount();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t2"]')!);
    await settle();
    press("S", { shiftKey: true });
    await settle();
    expect(await ids(engine, "set_aside")).toContain("v4:t2");
    expect(document.querySelector('[data-thread-id="v4:t2"]')).toBeNull();
    expect(document.querySelector("[data-sonner-toast]")!.textContent).toContain("Set aside");
    // ⌘Z (z) undoes it and the toast leaves with it (B5).
    press("z");
    await settle();
    expect(await ids(engine, "set_aside")).not.toContain("v4:t2");
    expect(document.querySelector('[data-sonner-toast]:not([data-removed="true"])')).toBeNull();
  });

  it("the page: every reply box open, Sam's saved draft marked Draft, no mode until a pick", async () => {
    await mount();
    await openSetAside();
    const [sam, lena] = cards();
    expect(sam!.textContent).toContain("Sam Oduya");
    expect(sam!.textContent).toContain("set aside Mon");
    expect(sam!.querySelector("[data-aside-box]")!.textContent).toBe(
      "DraftHi Sam, happy to. Pick any hour here: moduo.app/b/northwind/rebrand",
    );
    expect(lena!.querySelector("[data-aside-box]")!.textContent).toBe("Reply…");
    // 51 b: the bar keeps its tools until a card is selected.
    expect(modeRow()).toBeNull();
  });

  it("selecting a card turns on the mode row; Esc leaves it (AC40, AC56)", async () => {
    await mount();
    await openSetAside();
    press("j");
    await settle();
    const row = modeRow()!;
    expect(row).toBeTruthy();
    const words = row.textContent!;
    for (const w of ["Send & next", "Skip", "Done", "Snooze", "More", "1 of 3", "Leave"])
      expect(words).toContain(w);
    expect(words).not.toContain("·");
    expect(cards()[0]!.getAttribute("data-current")).toBe("true");
    // Skip moves to the next card.
    fireEvent.click(within(row).getByRole("button", { name: /Skip/ }));
    await settle();
    expect(modeRow()!.textContent).toContain("2 of 3");
    press("Escape");
    await settle();
    expect(modeRow()).toBeNull();
    expect(document.querySelector("[data-aside-card][data-current]")).toBeNull();
  });

  it("Send & next sends the reply, marks the email Done and moves on (AC40, 65 a)", async () => {
    const { engine, compose } = await mount();
    await openSetAside();
    press("j");
    await settle(20);
    expect(document.querySelector('[data-composer-v4="aside"]')).toBeTruthy();
    fireEvent.click(within(modeRow()!).getByRole("button", { name: /Send & next/ }));
    await settle(20);
    expect((await compose.listOutbox()).map((o) => o.subject)).toContain(
      "Re: Can we meet next week about the rebrand?",
    );
    expect(await ids(engine, "set_aside")).toEqual(["v4:a2", "v4:a3"]);
    const archive = await engine.listThreads({
      view: { kind: "unified", role: "archive" },
      limit: 100,
    });
    expect(archive.rows.map((r) => r.threadId)).toContain("v4:a1");
    expect(modeRow()!.textContent).toContain("1 of 2");
    expect(cards()[0]!.textContent).toContain("Lena Park");
  });

  it("a blank reply never sends; walking the cards with j leaves no empty drafts", async () => {
    const { engine, compose } = await mount();
    await openSetAside();
    press("j");
    await settle(20);
    press("j");
    await settle(20);
    // Lena's reply is empty: ⌘↵ puts the caret in the box and sends nothing.
    press("Enter", { metaKey: true });
    await settle(20);
    expect(await compose.listOutbox()).toHaveLength(0);
    expect(await ids(engine, "set_aside")).toHaveLength(3);
    press("j");
    await settle(20);
    press("Escape");
    await settle(20);
    const drafts = await compose.listDrafts();
    expect(drafts.map((d) => d.threadId)).toEqual(["v4:a1"]);
  });

  it("Skip (j) on the last card goes round to the first (G4)", async () => {
    await mount();
    await openSetAside();
    for (let i = 0; i < 3; i++) {
      press("j");
      await settle(20);
    }
    expect(modeRow()!.textContent).toContain("3 of 3");
    press("j");
    await settle(20);
    expect(modeRow()!.textContent).toContain("1 of 3");
    // The bar's Skip goes round too.
    press("k");
    await settle(20);
    expect(modeRow()!.textContent).toContain("3 of 3");
    fireEvent.click(within(modeRow()!).getByRole("button", { name: /Skip/ }));
    await settle(20);
    expect(modeRow()!.textContent).toContain("1 of 3");
  });

  it("x, ⇧J, ⇧K and ⌘A pick nothing on the page: e stays on the selected card (L11)", async () => {
    const { engine } = await mount();
    await openSetAside();
    press("j");
    await settle(20);
    press("x");
    press("J", { shiftKey: true });
    press("K", { shiftKey: true });
    press("a", { metaKey: true });
    await settle(20);
    expect(document.querySelector('[data-mode="mail:selection"]')).toBeNull();
    expect(modeRow()!.textContent).toContain("1 of 3");
    press("e");
    await settle(20);
    expect(await ids(engine, "set_aside")).toEqual(["v4:a2", "v4:a3"]);
  });

  it("a card's failed send shows on it with Retry, and keeps it after a visit (AC41)", async () => {
    const { compose } = await mount({ extra: ["asideFailed"] });
    await openSetAside();
    const sam = cards()[0]!;
    expect(within(sam).getByRole("alert").textContent).toBe(
      "Couldn't send. Google didn't answer.Retry",
    );
    press("j");
    await settle(20);
    press("j");
    await settle(20);
    expect((await compose.getDraft("draft-v4-aside"))!.doc.lastError).toBeTruthy();
    expect(within(cards()[0]!).getByRole("alert")).toBeTruthy();
  });

  it("empty, offline and 25 long (AC41)", async () => {
    await mount({ extra: ["asideEmpty"] });
    await openSetAside();
    expect(screen.getByText("Nothing set aside")).toBeTruthy();
    cleanup();
    await mount({ extra: ["offline"] });
    await openSetAside();
    expect(cards()[0]!.textContent).toContain("In Outbox. It sends when you're back online.");
    cleanup();
    await mount({ extra: ["asideLong"] });
    await openSetAside();
    expect(cards()).toHaveLength(25);
    press("j");
    await settle();
    expect(modeRow()!.textContent).toContain("1 of 25");
  });

  it("one edit is kept when you move on; a new email leaves the card's box in place", async () => {
    const { compose } = await mount();
    await openSetAside();
    press("j");
    await settle(20);
    press("j");
    await settle(20);
    await typeInBox("Looks good, one note on page 2.");
    press("j");
    await settle(20);
    const lena = (await compose.listDrafts()).find((d) => d.threadId === "v4:a2");
    expect(lena?.doc.text).toContain("Looks good, one note on page 2.");
    expect(cards()[1]!.querySelector("[data-aside-box]")!.textContent).toContain("Looks good");
    // c opens a new email over the page; closing it gives Marco's card its box back.
    fireEvent.keyDown(document.body, { key: "c", code: "KeyC" });
    await settle(20);
    expect(document.querySelector("[data-v4-new-email]")).toBeTruthy();
    press("Escape");
    await settle(30);
    expect(document.querySelector('[data-composer-v4="aside"]')).toBeTruthy();
    // Marco's untouched reply saved nothing (the closed new email is today's Drafts rule).
    const cardDrafts = (await compose.listDrafts()).map((d) => d.threadId).filter(Boolean);
    expect(cardDrafts.sort()).toEqual(["v4:a1", "v4:a2"]);
  });

  it("Undo send after Send & next brings Sam's card back with his reply", async () => {
    const { compose } = await mount();
    await openSetAside();
    press("j");
    await settle(20);
    fireEvent.click(within(modeRow()!).getByRole("button", { name: /Send & next/ }));
    await settle(30);
    expect(modeRow()!.textContent).toContain("1 of 2");
    press("z");
    await settle(40);
    expect(modeRow()!.textContent).toContain("1 of 3");
    const sam = cards()[0]!;
    expect(sam.getAttribute("data-current")).toBe("true");
    expect(sam.querySelector('[data-composer-v4="aside"]')!.textContent).toContain(
      "Hi Sam, happy to.",
    );
    const drafts = (await compose.listDrafts()).map((d) => d.threadId);
    expect(drafts.filter((id) => id === "v4:a1")).toHaveLength(1);
    expect(drafts).not.toContain("v4:a2");
    expect(await compose.listOutbox()).toHaveLength(0);
  });

  it("an edit survives going on and straight back (j, k)", async () => {
    await mount();
    await openSetAside();
    press("j");
    await settle(20);
    press("j");
    await settle(20);
    await typeInBox("Back to this one.");
    press("j");
    press("k");
    await settle(30);
    const lena = cards()[1]!;
    expect(lena.getAttribute("data-current")).toBe("true");
    expect(lena.querySelector('[data-composer-v4="aside"]')!.textContent).toContain(
      "Back to this one.",
    );
  });

  it("⌘↵ in the box sends; on the last card the mode ends and the page is clear", async () => {
    const { engine, compose } = await mount({ extra: ["asideEmpty"] });
    await engine.setAside!({ threadIds: ["v4:t5"], on: true });
    await settle();
    await openSetAside();
    expect(cards()).toHaveLength(1);
    press("j");
    await settle(20);
    await typeInBox("Paid, thank you.");
    const box = document.querySelector<HTMLElement>(
      '[data-composer-v4="aside"] [data-composer-body]',
    )!;
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    await settle(30);
    expect(await compose.listOutbox()).toHaveLength(1);
    expect(modeRow()).toBeNull();
    expect(screen.getByText("Nothing set aside")).toBeTruthy();
  });

  it("a saved reply with an unfilled blank still asks before Send & next", async () => {
    const { compose } = await mount();
    await compose.saveDraft({
      draftId: null,
      accountId: "acc-northwind",
      threadId: "v4:a3",
      doc: {
        messageId: "",
        fromName: "Maciej",
        fromAddr: "maciej@northwind.studio",
        to: ["Marco Bellini <marco@bellini.photo>"],
        cc: [],
        bcc: [],
        subject: "Re: Invoice 2026-114 for the Fjordline shoot",
        text: "Paid on date",
        html: '<p>Paid on <span data-moduo-blank="open">date</span></p>',
        inReplyTo: null,
        references: [],
        attachments: [],
        lastError: null,
      },
    });
    await openSetAside();
    fireEvent.click(cards()[2]!);
    await settle(30);
    fireEvent.click(within(modeRow()!).getByRole("button", { name: /Send & next/ }));
    await settle(20);
    expect(screen.getByText("Send with 1 blank unfilled?")).toBeTruthy();
    expect(await compose.listOutbox()).toHaveLength(0);
  });

  it("toasts sit above the bar's centre, one at a time, while v4 Mail shows", async () => {
    await mount();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t2"]')!);
    await settle();
    press("S", { shiftKey: true });
    await settle();
    const toaster = document.querySelector("[data-sonner-toaster]")!;
    expect(toaster.getAttribute("data-x-position")).toBe("center");
    expect(toaster.getAttribute("data-y-position")).toBe("bottom");
  });

  it("toasts read without a middle dot in v4 ('Done, in Archive'); today's keep theirs", () => {
    expect(triageToastLabel("done", 1, undefined, null, ", ")).toBe("Done, in Archive");
    expect(triageToastLabel("set_aside", 3, undefined, null, ", ")).toBe("3 set aside");
    expect(triageToastLabel("done", 1)).toBe("Done · in Archive");
    expect(setAsideWhen(V4_NOW_MS - 86_400_000, V4_NOW_MS)).toBe("set aside Mon");
  });
});

describe("an engine without Set aside (the real one, for now)", () => {
  it("shows no place, no row or toolbar action, and g h does nothing", async () => {
    await mount({ noVerb: true });
    expect(within(places()).queryByText("Set aside")).toBeNull();
    expect(document.querySelector('[data-row-actions] [aria-label^="Set aside"]')).toBeNull();
    press("g");
    press("h");
    await settle();
    expect(screen.queryByRole("heading", { name: "Set aside" })).toBeNull();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t2"]')!);
    await settle();
    const bar = document.querySelector<HTMLElement>("[data-reader-toolbar]")!;
    expect(within(bar).queryByRole("button", { name: /Set aside/ })).toBeNull();
  });
});

describe("with the flag off (AC72)", () => {
  it("today's ? sheet and ⌘K list neither ⇧S nor g h", () => {
    const today = mailPaletteActions(true, false).map((a) => a.id);
    const sheet = mailLegend(true, false).flatMap((g) => g.rows.flatMap((r) => r.ids));
    for (const id of V4_SET_ASIDE_KEYS) {
      expect(today).not.toContain(id);
      expect(sheet).not.toContain(id);
    }
  });

  it("⇧S and g h do nothing in today's Mail and aren't swallowed", async () => {
    const { engine } = await mount({ v4: false });
    const rail = document.querySelector<HTMLElement>('[data-mail-pane="rail"]')!;
    expect(within(rail).queryByText("Set aside")).toBeNull();
    press("g");
    press("h");
    await settle();
    expect(screen.queryByRole("heading", { name: "Set aside" })).toBeNull();
    let prevented = false;
    act(() => {
      const e = new KeyboardEvent("keydown", {
        key: "S",
        code: "KeyS",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(e);
      prevented = e.defaultPrevented;
    });
    await settle();
    expect(prevented).toBe(false);
    expect(await ids(engine, "set_aside")).toHaveLength(3);
  });
});

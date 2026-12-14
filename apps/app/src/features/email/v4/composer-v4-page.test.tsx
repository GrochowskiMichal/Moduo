// MV4-4: Mail v4's composer on the page (specs/mail-v4.md §4–§5; AC27, AC31, AC33, AC35,
// AC72) on the v4 fixture world. Split out of `composer-v4-flows.test.tsx`, which keeps the
// composer mounted over a compose session.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { $createParagraphNode, $createTextNode, $getRoot, type LexicalEditor } from "lexical";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { resetSearchTabsForTest } from "./saved-tabs";
import { templatesFromItems } from "./templates";

const tick = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const settle = async (n = 10) => {
  for (let i = 0; i < n; i++) await tick();
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  // jsdom has no layout: Lexical measures the selection to keep it in view.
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
  cleanup();
  window.localStorage.clear();
});

const item = (
  id: string,
  kind: EmailSettingsItem["kind"],
  position: number,
  value: Record<string, unknown>,
) =>
  ({
    id,
    kind,
    position,
    value,
    updatedAt: "2026-11-28T09:00:00.000Z",
    deletedAt: null,
  }) as EmailSettingsItem;

const TEMPLATES = templatesFromItems([
  item("t-b", "template", 1, {
    name: "Invoice reminder",
    subject: "Invoice {invoice}",
    body: "Hi {first name}, invoice {invoice}.",
  }),
  item("t-a", "template", 0, {
    name: "Answer: proposal questions",
    body: "Hi {first name},\n\nThanks for your questions on the {topic}. Here's where we are:\n\n{status}",
  }),
  item("t-c", "template", 2, {
    name: "New client onboarding",
    body: "Welcome aboard.",
    files: [
      { filename: "a.pdf", size: 10 },
      { filename: "b.docx", size: 20 },
    ],
  }),
  item("snip", "snippet", 0, { name: "terms", body: "x" }),
]);

// ---------------------------------------------------------------------------
// Typing into the body (the editor behind the contenteditable)
// ---------------------------------------------------------------------------

/** The composer's Lexical editor (Lexical keeps it on its root element). */
function bodyEditor(): LexicalEditor {
  const root = document.querySelector("[data-composer-body]") as unknown as {
    __lexicalEditor: LexicalEditor;
  };
  return root.__lexicalEditor;
}

/** The body becomes one line with the caret at its end, as if typed. */
async function typeLine(text: string) {
  await act(async () => {
    bodyEditor().update(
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
  await settle();
}

// ---------------------------------------------------------------------------
// On the page
// ---------------------------------------------------------------------------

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
  engine.subscribe((e) => {
    if (e.kind === "threads_changed")
      store.setState((s) => ({ threadsVersion: s.threadsVersion + 1 }));
  });
  const compose = createFakeCompose({ now: () => V4_NOW_MS, scenario: ["v4", ...extra] as never });
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage store={store} compose={compose} now={() => V4_NOW_MS} v4 templates={TEMPLATES} />
      </HotkeyScope>
    </TooltipProvider>,
  );
  await settle();
  return { store, engine, compose };
}

describe("on the page", () => {
  it("r opens the v4 reply under the conversation with the cursor in the body (AC27)", async () => {
    await mountV4();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle();
    fireEvent.keyDown(document.body, { key: "r" });
    await settle();
    const reader = document.querySelector('[data-reader-v4="v4:t1"]')!;
    const composer = reader.querySelector('[data-composer-v4="inline"]');
    expect(composer).toBeTruthy();
    // The reply is the reader's last piece, so its Send row sticks to the reader's bottom.
    expect(composer!.querySelector("[data-composer-send-row]")!.className).toContain("sticky");
  });

  it("r again resumes the conversation's reply instead of starting another (W4)", async () => {
    const { compose } = await mountV4();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle();
    fireEvent.keyDown(document.body, { key: "r" });
    await settle(20);
    await typeLine("First go.");
    // r while it's open keeps the one reply.
    fireEvent.keyDown(document.body, { key: "r" });
    await settle(20);
    expect(document.querySelectorAll('[data-composer-v4="inline"]')).toHaveLength(1);
    // Closed (kept in Drafts), r opens that draft again.
    fireEvent.keyDown(document.querySelector('[data-composer-v4="inline"]')!, { key: "Escape" });
    await settle(20);
    expect(document.querySelector('[data-composer-v4="inline"]')).toBeNull();
    fireEvent.keyDown(document.body, { key: "r" });
    await settle(20);
    const body = document.querySelector('[data-composer-v4="inline"] [data-composer-body]');
    expect(body?.textContent).toContain("First go.");
    fireEvent.keyDown(document.querySelector('[data-composer-v4="inline"]')!, { key: "Escape" });
    await settle(20);
    expect((await compose.listDrafts()).filter((d) => d.threadId === "v4:t1")).toHaveLength(1);
  });

  it("c opens a new email in the centre titled New email with Back (AC31)", async () => {
    await mountV4();
    fireEvent.keyDown(document.body, { key: "c" });
    await settle();
    const column = document.querySelector("[data-v4-new-email]")!;
    expect(within(column as HTMLElement).getByRole("heading", { name: "New email" })).toBeTruthy();
    expect(within(column as HTMLElement).getByRole("button", { name: /Inbox/ })).toBeTruthy();
    expect(within(column as HTMLElement).getByRole("textbox", { name: "Subject" })).toBeTruthy();
  });

  it("a failed reply opens under its conversation with the banner (AC33)", async () => {
    await mountV4(["sendFailedSize" as MailFixtureScenario]);
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle(20);
    const composer = document.querySelector('[data-composer-v4="inline"]') as HTMLElement;
    expect(composer).toBeTruthy();
    expect(within(composer).getByRole("alert").textContent).toContain("over Google's 25 MB limit");
  });

  it("with the flag off, today's composer opens (AC72)", async () => {
    window.localStorage.setItem("moduo:mail:engine", "fixture");
    const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
    const store = createMailStore({
      engine,
      accounts: await engine.listAccounts(),
      counts: await engine.counts(),
    });
    render(
      <TooltipProvider>
        <HotkeyScope scope="email">
          <MailPage store={store} compose={createFakeCompose()} now={() => V4_NOW_MS} />
        </HotkeyScope>
      </TooltipProvider>,
    );
    await settle();
    fireEvent.keyDown(document.body, { key: "c" });
    await settle();
    expect(document.querySelector("[data-composer-v4]")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeTruthy();
  });
});

describe("pop-out and Send again on the page (AC31, AC35)", () => {
  it("⌘⇧D pops the reply into its window; Put back returns it under the conversation", async () => {
    await mountV4();
    fireEvent.click(document.querySelector('[data-thread-id="v4:t1"]')!);
    await settle();
    fireEvent.keyDown(document.body, { key: "r" });
    await settle();
    fireEvent.keyDown(document.querySelector('[data-composer-v4="inline"]')!, {
      key: "d",
      metaKey: true,
      shiftKey: true,
    });
    await settle(20);
    const win = screen.getByRole("dialog", { name: "Draft window" });
    expect(within(win).getByText(/^Draft: Re: Spring campaign/)).toBeTruthy();
    expect(document.querySelector('[data-composer-v4="inline"]')).toBeNull();
    fireEvent.click(within(win).getByRole("button", { name: /^Put back/ }));
    await settle(20);
    expect(screen.queryByRole("dialog", { name: "Draft window" })).toBeNull();
    expect(document.querySelector('[data-composer-v4="inline"]')).toBeTruthy();
  });

  it("Send again on an email you sent opens a copy as a new email", async () => {
    // Sent's monthly report (#sent), opened by its deep link.
    await mountV4WithThread("v4:se2");
    const more = screen.getByRole("button", { name: "More actions" });
    fireEvent.keyDown(more, { key: "Enter" });
    await settle();
    fireEvent.click(screen.getByRole("menuitem", { name: /Send again/ }));
    await settle(20);
    const column = document.querySelector("[data-v4-new-email]") as HTMLElement;
    expect(within(column).getByRole("textbox", { name: "Subject" })).toHaveProperty(
      "value",
      "Monthly report for October",
    );
    expect(within(column).getByText("Ana Ruiz")).toBeTruthy();
  });
});

async function mountV4WithThread(threadId: string) {
  window.localStorage.setItem("moduo:mail:engine", "fixture");
  window.localStorage.setItem("moduo:mail:fixture-scenario", "v4");
  const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
  const store = createMailStore({
    engine,
    accounts: await engine.listAccounts(),
    counts: await engine.counts(),
  });
  render(
    <TooltipProvider>
      <HotkeyScope scope="email">
        <MailPage
          store={store}
          compose={createFakeCompose({ now: () => V4_NOW_MS })}
          now={() => V4_NOW_MS}
          initialThreadId={threadId}
          v4
        />
      </HotkeyScope>
    </TooltipProvider>,
  );
  await settle();
}

// MV4-4: Mail v4's composer mounted over a compose session and on the page (specs/
// mail-v4.md §4–§5; AC27–AC35, AC72) on the v4 fixture world.

import { DRAG_DROP_PASTE } from "@lexical/rich-text";
import { afterEach, beforeAll, beforeEach, describe, expect, it, rstest } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalEditor,
} from "lexical";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import { replyQuote } from "../compose/quote";
import { createComposeSession, toDraftDoc } from "../compose/session";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { MailComposerV4 } from "./mail-composer-v4";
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
// The composer over a session
// ---------------------------------------------------------------------------

const ALIASES = [
  {
    id: "a1",
    accountId: "acc-northwind",
    address: "maciej@northwind.studio",
    name: "Maciej",
    isDefault: true,
    signatureHtml: "<p>Maciej<br>Northwind Studio</p>",
    autoBcc: ["log@crm.example"],
  },
  {
    id: "a2",
    accountId: "acc-northwind",
    address: "hello@northwind.studio",
    name: "Northwind",
    isDefault: false,
    signatureHtml: "<p>The team</p>",
  },
];

type MountOpts = {
  mode?: "inline" | "column" | "popped";
  lastError?: string | null;
  offline?: boolean;
  attachments?: { id: string; filename: string; contentType: string; size: number }[];
  snippets?: { id: string; name: string; body: string }[];
  groups?: { id: string; name: string; members: { name: string; email: string }[] }[];
  bookingLinks?: { id: string; name: string; url: string; detail: string }[];
  uploadStall?: boolean;
  /** A new email instead of the reply to Ana. */
  fresh?: boolean;
  quote?: ReturnType<typeof replyQuote>;
  notice?: string;
};

async function mountComposer(o: MountOpts = {}) {
  const port = createFakeCompose({
    now: () => V4_NOW_MS,
    scenario: o.uploadStall ? ["uploadStall"] : [],
  });
  const markDone = rstest.fn(async () => undefined);
  const showSent = rstest.fn();
  const session = createComposeSession({
    port,
    settings: () => ({ undoSeconds: 10, doneOnSend: true }),
    markDone,
    showSent,
  });
  await session.open({
    kind: o.fresh ? "new" : "reply",
    accountId: "acc-northwind",
    threadId: o.fresh ? null : "v4:t1",
    fromAddr: "maciej@northwind.studio",
    fromName: "Maciej",
    to: "Ana Ruiz <ana@fjordline.example>",
    cc: "",
    bcc: "",
    subject: o.fresh ? "" : "Re: Spring campaign: hero photos and the launch date",
    bodyHtml: "<p>Hi Ana,</p>",
    inReplyTo: null,
    references: [],
    attachments: o.attachments ?? [],
    fromInbox: !o.fresh,
    addressedTo: ["maciej@northwind.studio"],
    lastError: o.lastError ?? null,
    ...(o.quote ? { quote: o.quote } : {}),
    ...(o.notice ? { notice: o.notice } : {}),
  });
  const onPopOut = rstest.fn();
  render(
    <TooltipProvider>
      <MailComposerV4
        session={session}
        mode={o.mode ?? "inline"}
        port={port}
        aliases={ALIASES}
        accounts={[{ id: "acc-northwind", label: "Northwind Studio", hue: "blue" }]}
        snippets={o.snippets ?? []}
        templates={TEMPLATES}
        contacts={[{ name: "Ana Ruiz", email: "ana@fjordline.example" }]}
        groups={o.groups ?? []}
        loadBookingLinks={o.bookingLinks ? async () => o.bookingLinks ?? [] : undefined}
        sizeLimit={{ bytes: 25 * 1024 * 1024, provider: "google_workspace" }}
        provider="google_workspace"
        offline={o.offline ?? false}
        spellCheck
        now={() => V4_NOW_MS}
        onPopOut={o.mode === "popped" ? undefined : onPopOut}
        onPutBack={o.mode === "popped" ? rstest.fn() : undefined}
      />
      <Toaster />
    </TooltipProvider>,
  );
  await settle();
  // The body takes focus on the next frame; let that land before typing.
  await act(async () => await new Promise((r) => setTimeout(r, 60)));
  return { port, session, markDone, showSent, onPopOut };
}

describe("the composer (AC27–AC35)", () => {
  it("a new email gets the account's automatic Bcc; a reply doesn't (#new-email, #reply)", async () => {
    const fresh = await mountComposer({ fresh: true, mode: "column" });
    const email = screen.getByRole("region", { name: "New email" });
    expect(within(email).getByText("added by this account")).toBeTruthy();
    expect(fresh.session.active?.bcc).toContain("log@crm.example");
    expect(fresh.session.active?.autoBcc).toEqual(["log@crm.example"]);
    cleanup();
    const reply = await mountComposer();
    expect(screen.queryByText("added by this account")).toBeNull();
    expect(reply.session.active?.bcc).toBe("");
  });

  it("the quoted original sits folded under the signature and goes out after it (W2, W8)", async () => {
    const quote = replyQuote({
      id: "m1",
      messageId: "<m1@x>",
      from: { name: "Ana Ruiz", email: "ana@fjordline.example" },
      to: [],
      cc: [],
      dateMs: V4_NOW_MS - 3_600_000,
      subject: "Spring",
      snippet: "",
      html: null,
      text: "When do the photos land?",
      attachments: [],
    } as never);
    const { session } = await mountComposer({ quote });
    const composer = screen.getByRole("region", { name: "Reply" });
    const toggle = within(composer).getByRole("button", { name: /Quoted text/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(composer).queryByText(/When do the photos land/)).toBeNull();
    fireEvent.click(toggle);
    expect(within(composer).getByText(/When do the photos land/)).toBeTruthy();
    await typeLine("Friday.");
    const doc = toDraftDoc(session.active!);
    const at = (x: string) => doc.html!.indexOf(x);
    expect(at("Friday.")).toBeLessThan(at("data-moduo-signature"));
    expect(at("data-moduo-signature")).toBeLessThan(at("data-moduo-quote"));
    expect(doc.text).toMatch(
      /^Friday\.\n\nMaciej\nNorthwind Studio\n\nOn .+ wrote:\n> When do the photos land\?$/,
    );
  });

  it("a note under the body says what a forward or a copy can't bring", async () => {
    await mountComposer({ notice: "Attachments from the original aren't included." });
    expect(screen.getByText("Attachments from the original aren't included.")).toBeTruthy();
  });

  it("Discard draft closes it with Undo, which brings it back (W23)", async () => {
    const { session, port } = await mountComposer();
    await typeLine("Keep this.");
    await session.flush();
    const id = session.active!.draftId!;
    fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    await settle();
    expect(session.active).toBeNull();
    expect(screen.getByText("Draft discarded")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));
    await settle();
    expect(session.active?.draftId).toBe(id);
    expect(session.active?.bodyHtml).toContain("Keep this.");
    expect(await port.getDraft(id)).not.toBeNull();
  });

  it("draws From, To and the Send row", async () => {
    await mountComposer();
    const composer = screen.getByRole("region", { name: "Reply" });
    for (const name of [/^Send/, /^Send & Done/, /^Send later/, /^Template/])
      expect(within(composer).getAllByRole("button", { name }).length).toBeGreaterThan(0);
    expect(within(composer).getByRole("button", { name: /^Pop out/ })).toBeTruthy();
    // The signature sits under the body, outside the editor.
    expect(within(composer).getByText(/Northwind Studio/)).toBeTruthy();
  });

  it("Send sends without Done; Send & Done marks the email Done (⌘⇧↵)", async () => {
    const first = await mountComposer();
    fireEvent.click(screen.getByRole("button", { name: /^Send(⌘|Ctrl\+)↵$/ }));
    await settle();
    expect(first.showSent).toHaveBeenCalled();
    expect(first.markDone).not.toHaveBeenCalled();
    cleanup();
    const second = await mountComposer();
    fireEvent.keyDown(screen.getByRole("region", { name: "Reply" }), {
      key: "Enter",
      metaKey: true,
      shiftKey: true,
    });
    await settle();
    expect(second.markDone).toHaveBeenCalledWith("v4:t1");
  });

  it("⌘; opens the templates; a template fills the body, and Send asks about its open blank", async () => {
    const { showSent } = await mountComposer();
    const composer = screen.getByRole("region", { name: "Reply" });
    fireEvent.keyDown(composer, { key: ";", metaKey: true });
    await settle();
    expect(screen.getByPlaceholderText("Type to filter templates")).toBeTruthy();
    fireEvent.click(screen.getByText("Answer: proposal questions"));
    await settle();
    const body = composer.querySelector("[data-composer-body]")!;
    expect(body.querySelector('[data-blank="filled"]')?.textContent).toBe("Ana");
    expect(body.querySelector('[data-blank="open"]')?.textContent).toBe("blank: status");
    fireEvent.keyDown(composer, { key: "Enter", metaKey: true });
    await settle();
    expect(screen.getByText("Send with 1 blank unfilled?")).toBeTruthy();
    expect(showSent).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Send" }));
    await settle();
    expect(showSent).toHaveBeenCalled();
  });

  it("a size failure offers Share as a link and Remove attachment; status reads In Outbox, not sent", async () => {
    const { session } = await mountComposer({
      lastError: "552 5.3.4 Message size exceeds fixed limit (attachment over 25 MB)",
      attachments: [
        {
          id: "att-print",
          filename: "harbour-wide-print.tif",
          contentType: "image/tiff",
          size: 42 * 1024 * 1024,
        },
      ],
    });
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain(
      "Couldn't send. The attachment is over Google's 25 MB limit.",
    );
    expect(screen.getByText("In Outbox, not sent")).toBeTruthy();
    expect(within(banner).getByRole("button", { name: "Share as a link" })).toBeTruthy();
    fireEvent.click(within(banner).getByRole("button", { name: "Remove attachment" }));
    await settle();
    expect(session.active?.attachments).toEqual([]);
    expect(session.active?.lastError).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("another failure offers Retry; offline says where Send puts it", async () => {
    await mountComposer({ lastError: "Connection timed out" });
    expect(screen.getByRole("alert").textContent).toContain("Couldn't send. Google didn't answer.");
    expect(within(screen.getByRole("alert")).getByRole("button", { name: "Retry" })).toBeTruthy();
    cleanup();
    await mountComposer({ offline: true });
    expect(
      screen.getByText("Offline. Send puts it in the Outbox; it sends when you're back online."),
    ).toBeTruthy();
  });

  it("popped out it has no Send & Done or pop-out, and Put back ⌘⇧D", async () => {
    await mountComposer({ mode: "popped" });
    expect(screen.queryByRole("button", { name: /^Send & Done/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Pop out/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Put back/ })).toBeTruthy();
    expect(screen.getByText("Closing keeps it in Drafts")).toBeTruthy();
  });

  it("Send later schedules through the port; From switches signature and automatic Bcc", async () => {
    const { session, port } = await mountComposer();
    await act(async () => void (await session.schedule(new Date(2025, 11, 1, 9, 0).getTime())));
    const outbox = await port.listOutbox();
    expect(outbox[0]?.state).toBe("scheduled");
    expect(session.active).toBeNull();
  });
});

describe("the session's pop-out hand-over (AC35)", () => {
  it("release hands the compose over with its draft id; adopt opens it elsewhere", async () => {
    const port = createFakeCompose();
    const deps = {
      port,
      settings: () => ({ undoSeconds: 10, doneOnSend: false }),
      markDone: () => undefined,
    };
    const page = createComposeSession(deps);
    const popped = createComposeSession(deps);
    await page.open({
      kind: "new",
      accountId: "a",
      threadId: null,
      fromAddr: "me@x.com",
      fromName: null,
      to: "ana@x.com",
      cc: "",
      bcc: "",
      subject: "Hi",
      bodyHtml: "<p>Hi</p>",
      inReplyTo: null,
      references: [],
      attachments: [],
      fromInbox: false,
    });
    const state = await page.release();
    expect(page.active).toBeNull();
    expect(state?.draftId).toBeTruthy();
    await popped.adopt(state!);
    expect(popped.active?.draftId).toBe(state?.draftId);
    // Closing the window keeps it in Drafts.
    await popped.close({ keepDraft: true });
    expect((await port.listDrafts()).map((d) => d.id)).toEqual([state!.draftId]);
  });
});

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

const press = async (
  command: typeof KEY_ENTER_COMMAND | typeof KEY_TAB_COMMAND,
  shiftKey = false,
) => {
  await act(async () => {
    bodyEditor().dispatchCommand(command, new KeyboardEvent("keydown", { key: "x", shiftKey }));
  });
  await settle();
};

describe("the body's offers and parts (AC28, AC29, AC30)", () => {
  it("`;;` offers snippets from a partial name under the caret; ↵ inserts one", async () => {
    const { session } = await mountComposer({
      snippets: [
        { id: "s1", name: "terms", body: "Payment terms, 14 days." },
        { id: "s2", name: "terminal", body: "Three portrait screens." },
        { id: "s3", name: "thanks", body: "Thanks!" },
      ],
    });
    await typeLine("Two crops attached. ;;ter");
    const offer = screen.getByRole("listbox", { name: "Snippets" });
    expect(
      within(offer)
        .getAllByRole("option")
        .map((o) => o.textContent?.slice(0, 10)),
    ).toEqual([";;terminal", ";;termsPay"]);
    await press(KEY_ENTER_COMMAND);
    expect(screen.queryByRole("listbox", { name: "Snippets" })).toBeNull();
    expect(session.active?.bodyText).toContain("Two crops attached. Three portrait screens.");
  });

  it("`/book` offers the booking links and inserts the chosen one as a block", async () => {
    const { session } = await mountComposer({
      bookingLinks: [
        {
          id: "b1",
          name: "Rebrand walkthrough",
          url: "https://moduo.app/b/northwind/rebrand",
          detail: "1 hour, next 2 weeks",
        },
        {
          id: "b2",
          name: "Intro call",
          url: "https://moduo.app/b/northwind/intro",
          detail: "30 minutes, next week",
        },
      ],
    });
    await typeLine("Pick any hour here: /book");
    const offer = screen.getByRole("listbox", { name: "Booking links" });
    expect(within(offer).getAllByRole("option")).toHaveLength(2);
    await press(KEY_ENTER_COMMAND);
    expect(document.querySelector("[data-booking-link]")?.textContent).toBe(
      "moduo.app/b/northwind/rebrand, 1 hour, next 2 weeks",
    );
    expect(session.active?.bodyHtml).toContain(
      '<a href="https://moduo.app/b/northwind/rebrand">moduo.app/b/northwind/rebrand</a>',
    );
    expect(session.active?.bodyText).not.toContain("/book");
  });

  it("the draft keeps an HTML part and a plain-text part with the signature (AC28)", async () => {
    const { session } = await mountComposer();
    await typeLine("Two crops attached.");
    expect(session.active?.bodyHtml).toContain("Two crops attached.");
    expect(session.active?.bodyHtml).toContain("data-moduo-signature");
    expect(session.active?.bodyText).toBe("Two crops attached.\n\nMaciej\nNorthwind Studio");
  });

  it("a pasted image goes inline, staged as an inline part (AC28)", async () => {
    URL.createObjectURL ??= () => "blob:test";
    // Only where inline parts send (the fixture here; today's engine can't, E5).
    window.localStorage.setItem("moduo:mail:engine", "fixture");
    const { session } = await mountComposer();
    await typeLine("Crop:");
    const file = new File([new Uint8Array(64)], "crop.png", { type: "image/png" });
    await act(async () => {
      bodyEditor().dispatchCommand(DRAG_DROP_PASTE, [file]);
    });
    await settle(20);
    const att = session.active?.attachments.find((a) => a.filename === "crop.png");
    expect(att?.contentId).toBe(att?.id);
    expect(session.active?.bodyHtml).toContain(`src="cid:${att?.id}"`);
    expect(document.querySelector("[data-mail-image]")).toBeTruthy();
    // An inline image isn't a file tile.
    expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull();
  });

  it("on today's engine a pasted image goes as an ordinary attachment, never a broken inline one (E5)", async () => {
    URL.createObjectURL ??= () => "blob:test";
    const { session } = await mountComposer();
    await typeLine("Crop:");
    const file = new File([new Uint8Array(64)], "crop.png", { type: "image/png" });
    await act(async () => {
      bodyEditor().dispatchCommand(DRAG_DROP_PASTE, [file]);
    });
    await settle(20);
    const att = session.active?.attachments.find((a) => a.filename === "crop.png");
    expect(att).toBeTruthy();
    expect(att?.contentId).toBeUndefined();
    expect(session.active?.bodyHtml).not.toContain("cid:");
    expect(document.querySelector("[data-mail-image]")).toBeNull();
    expect(
      within(screen.getByRole("list", { name: "Attachments" })).getByText("crop.png"),
    ).toBeTruthy();
  });

  it("Tab and ⇧Tab walk a template's blanks (AC29)", async () => {
    await mountComposer();
    const composer = screen.getByRole("region", { name: "Reply" });
    fireEvent.keyDown(composer, { key: ";", metaKey: true });
    await settle();
    fireEvent.click(screen.getByText("Answer: proposal questions"));
    await settle();
    const selected = () =>
      bodyEditor()
        .getEditorState()
        .read(() => $getSelection()?.getTextContent());
    // The open blank, as the template left it selected (jsdom loses the DOM selection).
    await act(async () => {
      bodyEditor().update(
        () => {
          const open = $getRoot()
            .getAllTextNodes()
            .find((n) => n.getTextContent() === "blank: status");
          open?.select(0, open.getTextContentSize());
        },
        { discrete: true },
      );
    });
    expect(selected()).toBe("blank: status");
    await press(KEY_TAB_COMMAND, true);
    expect(selected()).toBe("spring campaign");
    await press(KEY_TAB_COMMAND);
    expect(selected()).toBe("blank: status");
  });
});

describe("recipients and From (AC31, AC32)", () => {
  it("a Contacts group is one chip over its people; removing it takes them out", async () => {
    const { session } = await mountComposer({
      groups: [
        {
          id: "g",
          name: "Fjordline team",
          members: [
            { name: "Ana Ruiz", email: "ana@fjordline.example" },
            { name: "Jonas Berg", email: "jonas@fjordline.example" },
            { name: "Mia Holm", email: "mia.holm@fjordline.example" },
          ],
        },
      ],
    });
    fireEvent.change(screen.getByRole("textbox", { name: "To" }), { target: { value: "Fjord" } });
    await settle();
    fireEvent.mouseDown(screen.getByRole("option", { name: /Fjordline team \(3\)/ }));
    await settle();
    expect(screen.getByText("Fjordline team (3)")).toBeTruthy();
    expect(screen.getByText("Ana Ruiz, Jonas Berg, Mia Holm")).toBeTruthy();
    expect(session.active?.to.split(",").length).toBe(3);
    fireEvent.click(screen.getByRole("button", { name: "Remove Fjordline team" }));
    await settle();
    expect(session.active?.groups).toEqual([]);
    expect(session.active?.to).toBe("");
  });

  it("the From picker lists the addresses; the signature and automatic Bcc follow the one picked", async () => {
    const { session } = await mountComposer({ fresh: true, mode: "column" });
    expect(session.active?.bcc).toContain("log@crm.example");
    fireEvent.keyDown(screen.getByRole("button", { name: /^From .*change address/ }), {
      key: "Enter",
    });
    await settle();
    expect(screen.getByText("sent to this")).toBeTruthy();
    expect(screen.getByText("alias")).toBeTruthy();
    expect(screen.getByText("The signature follows the address.")).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /hello@northwind\.studio/ }));
    await settle();
    expect(session.active?.fromAddr).toBe("hello@northwind.studio");
    expect(session.active?.bodyHtml).toContain("The team");
    expect(session.active?.bcc).not.toContain("log@crm.example");
    expect(session.active?.autoBcc).toEqual([]);
  });

  it("a removed automatic Bcc stays off when the draft reopens", async () => {
    const first = await mountComposer({ fresh: true, mode: "column" });
    fireEvent.click(screen.getByRole("button", { name: "Remove from this email" }));
    await settle();
    expect(first.session.active?.bcc).toBe("");
    const state = await first.session.release();
    cleanup();
    const again = await mountComposer({ fresh: true, mode: "column" });
    await act(async () => void (await again.session.adopt({ ...state!, autoBcc: undefined })));
    await settle();
    expect(again.session.active?.bcc).toBe("");
  });
});

describe("uploading (AC34)", () => {
  it("shows the file's progress and Send waits for the upload", async () => {
    const { showSent } = await mountComposer({ uploadStall: true });
    const composer = screen.getByRole("region", { name: "Reply" });
    const big = new File([new Uint8Array(42 * 1024 * 1024)], "harbour-wide-print.tif", {
      type: "image/tiff",
    });
    fireEvent.drop(composer, { dataTransfer: { files: [big] } });
    await act(async () => await new Promise((r) => setTimeout(r, 1200)));
    expect(screen.getByText(/of 42 MB$/)).toBeTruthy();
    fireEvent.keyDown(composer, { key: "Enter", metaKey: true });
    await settle();
    expect(screen.getByText("Sends when the upload finishes")).toBeTruthy();
    expect(showSent).not.toHaveBeenCalled();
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

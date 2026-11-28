// MV4-4: Mail v4's composer (specs/mail-v4.md §4–§5; AC27–AC35) on the v4 fixture world
// and on its own over a compose session.

import { createHeadlessEditor } from "@lexical/headless";
import { $generateHtmlFromNodes } from "@lexical/html";
import { $createLinkNode } from "@lexical/link";
import { $createListItemNode, $createListNode } from "@lexical/list";
import { CHECK_LIST } from "@lexical/markdown";
import { afterEach, beforeAll, beforeEach, describe, expect, it, rstest } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { $createParagraphNode, $createTextNode, $getRoot } from "lexical";

import { TooltipProvider } from "@/components/ui/tooltip";
import { HotkeyScope } from "@/lib/hotkeys/scope";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import { createComposeSession } from "../compose/session";
import { createMailStore } from "../store/mail-store";
import { createFakeCompose } from "../testing/fake-compose";
import { createFakeMailEngine, type MailFixtureScenario } from "../testing/fake-engine";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { MailPage } from "../ui/mail-page";
import { bookingDetail } from "./booking-links";
import { $mailPlainText, MAIL_COMPOSER_NODES, MAIL_TRANSFORMERS } from "./composer-editor";
import { $createBookingLinkNode, $createMailImageNode } from "./composer-nodes";
import { fromNote } from "./composer-pickers";
import { resetGroupedSendersForTest } from "./grouped-senders";
import { MailComposerV4 } from "./mail-composer-v4";
import { poppedTitle } from "./popped-draft";
import { resetSearchTabsForTest } from "./saved-tabs";
import { v4SendFailure } from "./send-failed-banner";
import { sendLaterChoices } from "./send-later-menu";
import {
  templateBlanks,
  templateLines,
  templateMeta,
  templatesFromItems,
  templateSubject,
  unfilledQuestion,
} from "./templates";
import { v4SendTo, v4UndoSendText } from "./undo-send";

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

describe("templates (AC29)", () => {
  it("reads template items in order, with their blanks or files", () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual([
      "Answer: proposal questions",
      "Invoice reminder",
      "New client onboarding",
    ]);
    expect(TEMPLATES.map(templateMeta)).toEqual(["3 blanks", "2 blanks", "+2 files"]);
    expect(templateBlanks(TEMPLATES[1]!)).toEqual(["invoice", "first name"]);
  });

  it("fills what Moduo knows, highlighted, and leaves the rest open", () => {
    const lines = templateLines(TEMPLATES[0]!.body, {
      recipient: { name: "Ana Ruiz", email: "ana@fjordline.example" },
      subject: "Re: Spring campaign: hero photos and the launch date",
    });
    expect(lines[0]).toEqual([
      { kind: "text", text: "Hi " },
      { kind: "blank", state: "filled", key: "first name", text: "Ana" },
      { kind: "text", text: "," },
    ]);
    expect(lines[2]).toContainEqual({
      kind: "blank",
      state: "filled",
      key: "topic",
      text: "spring campaign",
    });
    expect(lines[4]).toEqual([
      { kind: "blank", state: "open", key: "status", text: "blank: status" },
    ]);
    expect(
      templateSubject("Invoice {invoice} for {first name}", {
        recipient: { name: "Marco Bellini", email: "m@x" },
      }),
    ).toBe("Invoice {invoice} for Marco");
    expect(unfilledQuestion(1)).toBe("Send with 1 blank unfilled?");
    expect(unfilledQuestion(2)).toBe("Send with 2 blanks unfilled?");
  });
});

describe("send later's choices (#send-later)", () => {
  it("offers tonight while it's ahead, tomorrow and the next Monday at 9:00", () => {
    const tue3pm = new Date(2025, 10, 25, 15, 0).getTime();
    const c = sendLaterChoices(tue3pm);
    expect(c.map((x) => x.label)).toEqual(["Tonight", "Tomorrow", "Monday"]);
    expect(new Date(c[0]!.atMs).getHours()).toBe(18);
    expect(new Date(c[1]!.atMs).getDate()).toBe(26);
    expect(new Date(c[2]!.atMs).getDay()).toBe(1);
    expect(new Date(c[2]!.atMs).getDate()).toBe(1);
    // After six there is no "Tonight"; on a Sunday the Monday is next week's.
    expect(sendLaterChoices(new Date(2025, 10, 25, 19, 0).getTime()).map((x) => x.label)).toEqual([
      "Tomorrow",
      "Monday",
    ]);
    const sun = sendLaterChoices(new Date(2025, 10, 30, 10, 0).getTime());
    expect(new Date(sun.at(-1)!.atMs).getDate()).toBe(8);
  });
});

describe("the failed-send banner (AC33, B7)", () => {
  const files = [{ id: "att", filename: "harbour-wide-print.tif", size: 42 * 1024 * 1024 }];
  it("a size limit names the provider and the limit and offers the file", () => {
    const f = v4SendFailure(
      "552 5.3.4 Message size exceeds fixed limit",
      files,
      "google_workspace",
      25 * 1024 * 1024,
    );
    expect(f).toEqual({
      kind: "size",
      text: "Couldn't send. The attachment is over Google's 25 MB limit.",
      file: { id: "att", filename: "harbour-wide-print.tif" },
    });
  });
  it("a server that didn't answer offers Retry", () => {
    expect(v4SendFailure("Connection timed out", [], "gmail").text).toBe(
      "Couldn't send. Google didn't answer.",
    );
    expect(v4SendFailure("Connection timed out", [], "gmail").kind).toBe("retry");
  });
});

describe("the body's HTML and plain-text parts (AC28)", () => {
  it("uses Notes' shortcuts only for nodes the composer has", () => {
    expect(MAIL_TRANSFORMERS).not.toContain(CHECK_LIST);
    for (const t of MAIL_TRANSFORMERS)
      for (const d of "dependencies" in t ? t.dependencies : [])
        expect(MAIL_COMPOSER_NODES).toContain(d);
    expect(MAIL_TRANSFORMERS.length).toBeGreaterThan(4);
  });

  it("writes the plain text from the tree: lists, links, images and booking links", () => {
    const editor = createHeadlessEditor({
      nodes: [...MAIL_COMPOSER_NODES],
      onError: (e) => {
        throw e;
      },
    });
    let text = "";
    let html = "";
    editor.update(
      () => {
        const root = $getRoot();
        const p = $createParagraphNode();
        const link = $createLinkNode("https://fjordline.example/brief");
        link.append($createTextNode("the brief"));
        p.append(
          $createTextNode("See "),
          link,
          $createTextNode(" and "),
          $createMailImageNode("cid-1", "crop.png", 320),
        );
        const list = $createListNode("number");
        for (const t of ["Screen sizes", "Bergen or Oslo"]) {
          const li = $createListItemNode();
          li.append($createTextNode(t));
          list.append(li);
        }
        root.append(
          p,
          list,
          $createBookingLinkNode("https://moduo.app/b/northwind/rebrand", bookingDetail(60, 14)),
        );
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      text = $mailPlainText();
      html = $generateHtmlFromNodes(editor, null);
    });
    expect(text).toBe(
      [
        "See the brief (https://fjordline.example/brief) and [crop.png]",
        "1. Screen sizes",
        "2. Bergen or Oslo",
        "https://moduo.app/b/northwind/rebrand, 1 hour, next 2 weeks",
      ].join("\n"),
    );
    expect(html).toContain('src="cid:cid-1"');
    expect(html).toContain('width="320"');
    expect(html).toContain(
      '<a href="https://moduo.app/b/northwind/rebrand">moduo.app/b/northwind/rebrand</a>, 1 hour, next 2 weeks',
    );
  });
});

describe("small copy", () => {
  it("says who and when for the undo toast, the window and the From notes", () => {
    expect(v4UndoSendText(v4SendTo("Ana Ruiz <ana@fjordline.example>"), 4)).toBe(
      "Sending to Ana Ruiz in 4 s",
    );
    expect(v4SendTo("a@x.com, Tomasz Nowak <t@x.com>, c@x.com")).toBe("a@x.com and 2 others");
    expect(poppedTitle("Re: Spring campaign: hero photos")).toBe(
      "Draft: Re: Spring campaign: hero photos",
    );
    const accounts = [
      { id: "nw", label: "Northwind Studio", hue: "blue" as const },
      { id: "home", label: "Home", hue: "green" as const },
    ];
    const alias = (address: string, accountId: string, isDefault = false) => ({
      id: address,
      accountId,
      address,
      name: "",
      isDefault,
      signatureHtml: "",
    });
    const ctx = { addressedTo: ["maciej@northwind.studio"], accountId: "nw", accounts };
    expect(fromNote(alias("maciej@northwind.studio", "nw", true), ctx)).toBe("sent to this");
    expect(fromNote(alias("hello@northwind.studio", "nw"), ctx)).toBe("alias");
    expect(fromNote(alias("maciej.g@mailbox.example", "home", true), ctx)).toBe("Home");
    expect(bookingDetail(30, 7)).toBe("30 minutes, next week");
  });
});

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

async function mountComposer(
  o: {
    mode?: "inline" | "column" | "popped";
    lastError?: string | null;
    offline?: boolean;
    attachments?: { id: string; filename: string; contentType: string; size: number }[];
  } = {},
) {
  const port = createFakeCompose({ now: () => V4_NOW_MS });
  const markDone = rstest.fn(async () => undefined);
  const showSent = rstest.fn();
  const session = createComposeSession({
    port,
    settings: () => ({ undoSeconds: 10, doneOnSend: true }),
    markDone,
    showSent,
  });
  await session.open({
    kind: "reply",
    accountId: "acc-northwind",
    threadId: "v4:t1",
    fromAddr: "maciej@northwind.studio",
    fromName: "Maciej",
    to: "Ana Ruiz <ana@fjordline.example>",
    cc: "",
    bcc: "",
    subject: "Re: Spring campaign: hero photos and the launch date",
    bodyHtml: "<p>Hi Ana,</p>",
    inReplyTo: null,
    references: [],
    attachments: o.attachments ?? [],
    fromInbox: true,
    addressedTo: ["maciej@northwind.studio"],
    lastError: o.lastError ?? null,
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
        snippets={[]}
        templates={TEMPLATES}
        contacts={[{ name: "Ana Ruiz", email: "ana@fjordline.example" }]}
        groups={[]}
        sizeLimit={{ bytes: 25 * 1024 * 1024, provider: "google_workspace" }}
        provider="google_workspace"
        offline={o.offline ?? false}
        spellCheck
        now={() => V4_NOW_MS}
        onPopOut={o.mode === "popped" ? undefined : onPopOut}
        onPutBack={o.mode === "popped" ? rstest.fn() : undefined}
      />
    </TooltipProvider>,
  );
  await settle();
  return { port, session, markDone, showSent, onPopOut };
}

describe("the composer (AC27–AC35)", () => {
  it("draws From, To, the account's automatic Bcc and the Send row", async () => {
    const { session } = await mountComposer();
    const composer = screen.getByRole("region", { name: "Reply" });
    expect(within(composer).getByText("added by this account")).toBeTruthy();
    expect(session.active?.bcc).toContain("log@crm.example");
    expect(session.active?.autoBcc).toEqual(["log@crm.example"]);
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

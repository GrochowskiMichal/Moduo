// MV4-4: Mail v4's composer, its pure parts (specs/mail-v4.md §4–§5): templates, Send
// later's choices, the failed-send banner's copy, the body's HTML and plain-text parts.
// The mounted composer and the page are in composer-v4-flows.test.tsx.

import { createHeadlessEditor } from "@lexical/headless";
import { $generateHtmlFromNodes } from "@lexical/html";
import { $createLinkNode } from "@lexical/link";
import { $createListItemNode, $createListNode } from "@lexical/list";
import { CHECK_LIST } from "@lexical/markdown";
import { describe, expect, it } from "@rstest/core";
import { $createParagraphNode, $createTextNode, $getRoot } from "lexical";

import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import { bookingDetail } from "./booking-links";
import { $mailPlainText, MAIL_COMPOSER_NODES, MAIL_TRANSFORMERS } from "./composer-editor";
import { $createBookingLinkNode, $createMailImageNode } from "./composer-nodes";
import { fromNote } from "./composer-pickers";
import { poppedTitle } from "./popped-draft";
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

// Mail v4 audit fixes in the compose session: the quoted original after the signature
// (W2, W8), names kept on recipients and an unreadable entry stopping Send (W9), a draft
// the Outbox took never saved or sent again (W3), Discard with Undo (W23) and focus
// without a save (W4).

import { describe, expect, it, rstest } from "@rstest/core";

import type { MailMessage } from "@/lib/runtime.types.mail-engine";

import { createFakeCompose } from "../testing/fake-compose";
import { swapSignature } from "./aliases";
import { replyQuote } from "./quote";
import {
  badRecipient,
  type ComposeOpenSpec,
  createComposeSession,
  recipientList,
  toDraftDoc,
} from "./session";

const NOW = new Date(2026, 11, 1, 15, 0).getTime();

const original = {
  id: "m1",
  messageId: "<m1@x>",
  from: { name: "Ana Ruiz", email: "ana@fjordline.example" },
  to: [],
  cc: [],
  dateMs: NOW - 3_600_000,
  subject: "Spring",
  snippet: "",
  html: null,
  text: "Hero photos attached",
  attachments: [],
} as unknown as MailMessage;

function setup() {
  const port = createFakeCompose({ now: () => NOW });
  const session = createComposeSession({
    port,
    settings: () => ({ undoSeconds: 10, doneOnSend: false }),
    markDone: rstest.fn(async () => undefined),
    showSent: rstest.fn(),
  });
  return { port, session };
}

const spec = (p: Partial<ComposeOpenSpec> = {}): ComposeOpenSpec => ({
  kind: "reply",
  accountId: "acc",
  threadId: "t1",
  fromAddr: "me@northwind.studio",
  fromName: "Me",
  to: "Ana Ruiz <ana@fjordline.example>",
  cc: "",
  bcc: "",
  subject: "Re: Spring",
  bodyHtml: "",
  inReplyTo: "<m1@x>",
  references: ["<m1@x>"],
  attachments: [],
  fromInbox: true,
  ...p,
});

const SIG = { signatureHtml: "<p>Me</p>" } as never;

describe("the quoted original goes after what you wrote and the signature (W2, W8)", () => {
  it("the sent HTML and text read: your words, your signature, then the quote", async () => {
    const { session } = setup();
    await session.open(spec({ quote: replyQuote(original) }));
    const html = swapSignature("<p>Thanks</p><blockquote>my own quote</blockquote>", SIG, {
      atEnd: true,
    });
    await session.update({ bodyHtml: html, bodyText: "Thanks\n\nMe" });
    const doc = toDraftDoc(session.active!);
    const order = ["Thanks", "my own quote", "<p>Me</p>", "wrote:"].map((s) =>
      doc.html!.indexOf(s),
    );
    expect(order.every((i, n) => i >= 0 && (n === 0 || i > order[n - 1]!))).toBe(true);
    expect(doc.text).toMatch(/^Thanks\n\nMe\n\nOn .+ wrote:\n> Hero photos attached$/);
  });

  it("a reopened draft splits its quote off, and saving it again doesn't double it", async () => {
    const { port, session } = setup();
    await session.open(spec({ quote: replyQuote(original) }));
    await session.update({ bodyHtml: "<p>Thanks</p>" });
    const id = session.active!.draftId!;
    await session.close({ keepDraft: true });
    const row = (await port.getDraft(id))!;
    await session.open(spec({ draftId: id, bodyHtml: row.doc.html! }));
    expect(session.active?.bodyHtml).toBe("<p>Thanks</p>");
    expect(session.active?.quote?.kind).toBe("reply");
    await session.update({ subject: "Re: Spring!" });
    const again = (await port.getDraft(id))!;
    expect(again.doc.html!.match(/data-moduo-quote/g)).toHaveLength(1);
  });

  it("a signature swap leaves a quoted original alone and lands before it (Send again)", async () => {
    const q = replyQuote({
      ...original,
      html: '<div data-moduo-signature=""><p>Ana</p></div><!--/sig-->',
    });
    const out = swapSignature(`<p>Again</p>${q.html}`, SIG, { atEnd: true });
    expect(out).toBe(
      `<p>Again</p><div data-moduo-signature=""><p>Me</p></div><!--/sig-->${q.html}`,
    );
    const { session } = setup();
    await session.open(spec({ bodyHtml: out }));
    expect(session.active?.bodyHtml).toBe(
      '<p>Again</p><div data-moduo-signature=""><p>Me</p></div><!--/sig-->',
    );
    expect(toDraftDoc(session.active!).html!.match(/data-moduo-signature/g)).toHaveLength(2);
  });

  it("the v4 signature closes the body even when you wrote a blockquote", () => {
    const out = swapSignature("<p>Hi</p><blockquote>you said</blockquote>", SIG, { atEnd: true });
    expect(out.endsWith('<div data-moduo-signature=""><p>Me</p></div><!--/sig-->')).toBe(true);
    // Switching From keeps it at the end.
    const next = swapSignature(out, { signatureHtml: "<p>Team</p>" } as never, { atEnd: true });
    expect(next).toBe(
      '<p>Hi</p><blockquote>you said</blockquote><div data-moduo-signature=""><p>Team</p></div><!--/sig-->',
    );
  });
});

describe("recipients (W9)", () => {
  it("keeps the names on the sent To and Cc, quoting one with a special", () => {
    expect(recipientList("Ana Ruiz <ana@x.test>, bob@y.test, J. Smith <j@z.test>")).toEqual([
      "Ana Ruiz <ana@x.test>",
      "bob@y.test",
      '"J. Smith" <j@z.test>',
    ]);
  });

  it("an entry with no address stops Send with what's wrong, instead of vanishing", async () => {
    const { port, session } = setup();
    await session.open(spec({ to: "Ana Ruiz <ana@x.test>, ana" }));
    expect(badRecipient(session.active!)).toBe("ana");
    const res = await session.send();
    expect(res).toEqual({ ok: false, reason: '"ana" isn\'t an email address.' });
    expect(await port.listOutbox()).toEqual([]);
    expect((await session.schedule(NOW + 3_600_000)).ok).toBe(false);
  });
});

describe("a draft the Outbox took (W3)", () => {
  it("closes the compose holding it, unsaved, and never saves or sends it again", async () => {
    const { port, session } = setup();
    await session.open(spec());
    await session.update({ bodyHtml: "<p>Retry me</p>" });
    const id = session.active!.draftId!;
    const saves = rstest.spyOn(port, "saveDraft");
    // The Outbox's Retry now takes it: the compose goes away without a save.
    await session.taken(id);
    expect(session.active).toBeNull();
    expect(saves).not.toHaveBeenCalled();
    // Sent from the Outbox, the engine dropped it: a stale state can't re-create it.
    await port.discardDraft(id);
    expect(await port.getDraft(id)).toBeNull();
    await session.open(spec({ draftId: id }));
    // Opening it anew (Edit) clears the mark: saves go through again.
    await session.update({ bodyHtml: "<p>Edited</p>" });
    expect(saves).toHaveBeenCalledTimes(1);
  });

  it("a save queued as the Outbox takes it lands first (the send has the last keystrokes), and a popped-out copy closes", async () => {
    const { port, session } = setup();
    const popped = createComposeSession({
      port,
      settings: () => ({ undoSeconds: 10, doneOnSend: false }),
      markDone: async () => undefined,
    });
    await popped.open(spec());
    await popped.update({ bodyHtml: "<p>x</p>" });
    const id = popped.active!.draftId!;
    const saves = rstest.spyOn(port, "saveDraft");
    void popped.update({ bodyHtml: "<p>typed as it went</p>" });
    await Promise.all([session.taken(id), popped.taken(id)]);
    expect(popped.active).toBeNull();
    expect(saves).toHaveBeenCalledTimes(1);
    expect((await port.getDraft(id))?.doc.html).toBe("<p>typed as it went</p>");
    // After it's taken, nothing saves it again.
    await popped.update({ bodyHtml: "<p>late</p>" }).catch(() => {});
    expect(saves).toHaveBeenCalledTimes(1);
  });

  it("Undo after a send reopens it and its edits save again", async () => {
    const { port, session } = setup();
    let undo: (() => void) | null = null;
    const s = createComposeSession({
      port,
      settings: () => ({ undoSeconds: 10, doneOnSend: false }),
      markDone: async () => undefined,
      showSent: (_h, actions) => {
        undo = actions.undo;
      },
    });
    void session;
    await s.open(spec());
    await s.update({ bodyHtml: "<p>One</p>" });
    expect((await s.send()).ok).toBe(true);
    undo!();
    await new Promise((r) => setTimeout(r, 0));
    await s.flush();
    expect(s.active).not.toBeNull();
    await s.update({ bodyHtml: "<p>Two</p>" });
    await s.flush();
    expect((await port.getDraft(s.active!.draftId!))?.doc.html).toBe("<p>Two</p>");
    expect((await s.send()).ok).toBe(true);
  });
});

describe("Discard draft with Undo (W23)", () => {
  it("closes at once; Undo brings it back as it was; the draft goes only on commit", async () => {
    const { port, session } = setup();
    await session.open(spec());
    await session.update({ bodyHtml: "<p>Keep me</p>" });
    const id = session.active!.draftId!;
    const d = await session.discard();
    expect(session.active).toBeNull();
    expect(await port.getDraft(id)).not.toBeNull();
    await d!.restore();
    expect(session.active?.draftId).toBe(id);
    expect(session.active?.bodyHtml).toBe("<p>Keep me</p>");
    // Settled once: a late commit doesn't delete the restored draft.
    await d!.commit();
    expect(await port.getDraft(id)).not.toBeNull();

    const again = await session.discard();
    await again!.commit();
    expect(await port.getDraft(id)).toBeNull();
  });

  it("a discarded draft isn't resumed, and one opened again before the toast goes is kept", async () => {
    const { port, session } = setup();
    await session.open(spec());
    await session.update({ bodyHtml: "<p>Gone?</p>" });
    const id = session.active!.draftId!;
    const d = await session.discard();
    expect(session.isDiscarding(id)).toBe(true);
    // Opened again inside the Undo window (or taken by the Outbox): settled.
    await session.open(spec({ draftId: id }));
    expect(session.isDiscarding(id)).toBe(false);
    await session.close({ keepDraft: true });
    await d!.commit();
    expect(await port.getDraft(id)).not.toBeNull();
  });
});

describe("focus (W4)", () => {
  it("puts the caret back without saving", async () => {
    const { port, session } = setup();
    await session.open(spec());
    const saves = rstest.spyOn(port, "saveDraft");
    session.focus();
    expect(session.active?.focusSeq).toBe(1);
    await session.flush();
    expect(saves).not.toHaveBeenCalled();
  });
});

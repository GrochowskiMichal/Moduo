// MV4-7: what Send later and the Outbox say (specs/mail-v4.md §6, AC36–AC38). Times
// are written through the house formatter, so these read the same on any clock.

import { describe, expect, it } from "@rstest/core";

import type { MailDraftRow, MailOutboxItem } from "@/lib/runtime.types.mail-compose";
import { formatDate, formatTime } from "@/lib/time-format";

import { v4Flags } from "./list-model";
import {
  buildOutbox,
  isOutboxRowId,
  lateNote,
  lateShort,
  outboxExtras,
  outboxFacts,
  outboxNote,
  outboxPlace,
  outboxRecipients,
  outboxWho,
  quitDue,
  quitItem,
  quitLine,
  quitListLabel,
  sendsText,
  sharedLinkDoc,
  type V4OutboxEntry,
} from "./outbox-model";
import { outboxFailure } from "./outbox-reader";
import { SEND_LATER_CONDITION, sendLaterChoices } from "./send-later-menu";

/** Tuesday 25 Nov 2025, 15:00 (the frames' day). */
const NOW = new Date(2025, 10, 25, 15, 0).getTime();
const at = (day: number, h: number, m = 0) => new Date(2025, 10, 25 + day, h, m).getTime();
const wd = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: "short" });

const draft = (id: string, over: Partial<MailDraftRow["doc"]> = {}, ago = 0): MailDraftRow => ({
  id,
  accountId: "acc-northwind",
  threadId: null,
  updatedAtMs: NOW - ago,
  serverUid: null,
  queued: true,
  doc: {
    messageId: "",
    fromName: "Maciej",
    fromAddr: "maciej@northwind.studio",
    to: ["Ana Ruiz <ana@fjordline.example>"],
    cc: ["Tomasz Nowak <tomasz@northwind.studio>"],
    bcc: [],
    subject: "Re: Spring campaign: hero photos and the launch date",
    text: "Hi Ana,\n\nTwo crops attached.",
    html: null,
    inReplyTo: null,
    references: [],
    attachments: [],
    lastError: null,
    ...over,
  },
});

const item = (id: string, draftId: string, over: Partial<MailOutboxItem> = {}): MailOutboxItem => ({
  id,
  accountId: "acc-northwind",
  draftId,
  subject: "",
  to: [],
  state: "scheduled",
  attempts: 0,
  lastError: null,
  notBeforeMs: at(6, 9),
  scheduledForMs: at(6, 9),
  ...over,
});

describe("Send later's picker (#send-later, AC36)", () => {
  it("offers Tonight 18:00, Tomorrow 9:00 and Monday 9:00, then Pick a time", () => {
    const c = sendLaterChoices(NOW);
    expect(c.map((x) => x.label)).toEqual(["Tonight", "Tomorrow", "Monday"]);
    expect(c.map((x) => x.atMs)).toEqual([at(0, 18), at(1, 9), at(6, 9)]);
    // On the person's clock: "Wed 9:00", "1 Dec, 9:00".
    expect(c[0]!.when).toBe(formatTime(at(0, 18)));
    expect(c[1]!.when).toBe(`${wd(at(1, 9))} ${formatTime(at(1, 9))}`);
    expect(c[2]!.when).toBe(`${formatDate(at(6, 9), new Date(NOW))}, ${formatTime(at(6, 9))}`);
  });

  it("just after midnight offers this morning 9:00, not the day after's (W20)", () => {
    const early = new Date(2025, 10, 26, 0, 30).getTime();
    const c = sendLaterChoices(early);
    expect(c.map((x) => x.label)).toEqual(["This morning", "This evening", "Tomorrow", "Monday"]);
    expect(c[0]!.atMs).toBe(at(1, 9));
    expect(c[0]!.when).toBe(formatTime(at(1, 9)));
    expect(c[2]!.atMs).toBe(at(2, 9));
  });

  it("states the condition in the spec's words", () => {
    expect(SEND_LATER_CONDITION).toBe(
      "Sends while Moduo is open on this computer. If it's closed or asleep then, it sends when Moduo next opens and says it was late.",
    );
  });
});

describe("the Outbox's rows (#outbox, AC36)", () => {
  const entries = buildOutbox(
    [item("o2", "d2", { notBeforeMs: at(1, 9), scheduledForMs: at(1, 9) }), item("o1", "d1")],
    new Map([
      ["d1", draft("d1", {}, 10 * 60_000)],
      [
        "d2",
        draft(
          "d2",
          {
            to: ["Marco Bellini <marco@bellini.photo>"],
            cc: [],
            subject: "Re: Invoice 2026-114 for the Fjordline shoot",
          },
          30 * 60_000,
        ),
      ],
    ]),
    [],
    NOW,
  );

  const ana = entries.find((e) => e.outboxId === "o1")!;
  const marco = entries.find((e) => e.outboxId === "o2")!;

  it("lists the one that sends soonest first, with rows that aren't conversations (call 94)", () => {
    expect(entries.map((e) => e.kind)).toEqual(["scheduled", "scheduled"]);
    // Marco's goes tomorrow, Ana's on Monday: Marco's leads though Ana's was queued last.
    expect(entries.map((e) => e.outboxId)).toEqual(["o2", "o1"]);
    expect(entries.every((e) => isOutboxRowId(e.id))).toBe(true);
    expect(isOutboxRowId("v4:t1")).toBe(false);
  });

  it("puts one with no send time (sending, waiting for a connection) before the scheduled (call 94)", () => {
    const list = buildOutbox(
      [
        item("o1", "d1"),
        item("o3", "d3", { state: "pending", notBeforeMs: NOW - 60_000, scheduledForMs: null }),
        item("o2", "d2", { notBeforeMs: at(1, 9), scheduledForMs: at(1, 9) }),
        item("o4", "d4", { state: "pending", notBeforeMs: NOW - 120_000, scheduledForMs: null }),
      ],
      new Map([
        ["d1", draft("d1", {}, 1)],
        ["d2", draft("d2", {}, 2)],
        ["d3", draft("d3", {}, 3 * 60_000)],
        ["d4", draft("d4", {}, 5 * 60_000)],
      ]),
      [],
      NOW,
    );
    // The longest waiting first, then the scheduled by when they go.
    expect(list.map((e) => e.outboxId)).toEqual(["o4", "o3", "o2", "o1"]);
    expect(list.map((e) => e.kind)).toEqual(["waiting", "waiting", "scheduled", "scheduled"]);
  });

  it('reads "To Ana Ruiz" with "Sends Mon 1 Dec, 9:00"', () => {
    expect(outboxWho(ana)).toBe("To Ana Ruiz");
    expect(outboxRecipients(ana)).toBe("to Ana Ruiz, Tomasz Nowak");
    expect(sendsText(at(6, 9), NOW)).toBe(
      `Sends ${wd(at(6, 9))} ${formatDate(at(6, 9), new Date(NOW))}, ${formatTime(at(6, 9))}`,
    );
    expect(sendsText(at(1, 9), NOW)).toBe(`Sends ${wd(at(1, 9))} ${formatTime(at(1, 9))}`);
    const x = outboxExtras(ana, NOW, false);
    expect(x).toMatchObject({
      who: "To Ana Ruiz",
      when: `${wd(at(6, 9))} ${formatTime(at(6, 9))}`,
      snippet: "Hi Ana,",
      still: true,
    });
    expect(outboxExtras(marco, NOW, false).when).toBe(`Tomorrow ${formatTime(at(1, 9))}`);
  });

  it("says the time once per row and the condition once above them (D11)", () => {
    const x = outboxExtras(ana, NOW, false);
    // No chip repeating the date slot's moment.
    expect(x.outbox).toBeUndefined();
    expect(v4Flags({ senders: [], hasAttachments: false } as never, x, NOW)).toEqual([]);
    expect(outboxNote(entries)).toBe("Sends while Moduo is open on this computer");
    expect(outboxNote([])).toBeNull();
  });

  it("the place shows while it holds mail and hides when empty", () => {
    expect(outboxPlace(entries)).toEqual({ count: 2, failed: 0 });
    expect(outboxPlace([])).toEqual({ count: 0, failed: 0 });
  });
});

describe("a scheduled send that failed (2a:outbox-failed, AC33)", () => {
  const failed = draft("d2", {
    to: ["Marco Bellini <marco@bellini.photo>"],
    cc: [],
    lastError: "Authentication failed: sign in again (invalid_grant)",
    scheduledForMs: at(0, 9),
  });
  const entries = buildOutbox([item("o1", "d1")], new Map([["d1", draft("d1")]]), [failed], NOW);

  it('counts "1 failed" and names the time on the row', () => {
    expect(outboxPlace(entries)).toEqual({ count: 2, failed: 1 });
    const e = entries.find((x) => x.kind === "failed")!;
    expect(e.id).toBe("outbox-draft:d2");
    expect(outboxExtras(e, NOW, false).outbox).toEqual({
      text: `Couldn't send at ${formatTime(at(0, 9))}`,
      tone: "warn",
    });
  });

  it('the banner reads "Couldn\'t send at 9:00. Google asked you to sign in again."', () => {
    const e = entries.find((x) => x.kind === "failed")!;
    expect(outboxFailure(e, "google_workspace").text).toBe(
      `Couldn't send at ${formatTime(at(0, 9))}. Google asked you to sign in again.`,
    );
    // A plain send that failed keeps the composer's words.
    const plain = { ...e, atMs: null, error: "Connection timed out" } as V4OutboxEntry;
    expect(outboxFailure(plain, "gmail").text).toBe("Couldn't send. Google didn't answer.");
  });
});

describe("waiting offline (#offline)", () => {
  it("a due send that hasn't gone waits for a connection", () => {
    const [e] = buildOutbox(
      [item("o1", "d1", { state: "pending", notBeforeMs: NOW - 60_000, scheduledForMs: null })],
      new Map([["d1", draft("d1")]]),
      [],
      NOW,
    );
    expect(e!.kind).toBe("waiting");
    expect(outboxExtras(e!, NOW, true)).toMatchObject({
      snippet: "Sends when you're back online",
      outbox: { text: "Waiting for connection", tone: null },
    });
  });
});

describe("the late note (#sent-late, AC37)", () => {
  it("says how late, why and when it went", () => {
    const late = { scheduledForMs: at(0, 9), sentAtMs: at(0, 9, 40), why: "asleep" as const };
    expect(lateShort(late)).toBe("Sent 40 min late");
    expect(lateNote(late)).toBe(
      `Sent 40 min late: your computer was asleep at ${formatTime(at(0, 9))}. It went at ${formatTime(at(0, 9, 40))}.`,
    );
    expect(lateNote({ ...late, sentAtMs: at(0, 11, 20), why: "closed" })).toBe(
      `Sent 2 h 20 min late: Moduo was closed at ${formatTime(at(0, 9))}. It went at ${formatTime(at(0, 11, 20))}.`,
    );
    // A Sent row carries the short flag.
    const flags = v4Flags({ senders: [], hasAttachments: false, sentLate: late } as never, {}, NOW);
    expect(flags).toEqual([{ id: "late", text: "Sent 40 min late" }]);
  });
});

describe("quitting with mail due (#quit, AC38)", () => {
  const tomorrow = buildOutbox(
    [item("o2", "d2", { notBeforeMs: at(1, 9), scheduledForMs: at(1, 9) })],
    new Map([
      [
        "d2",
        draft("d2", {
          to: ["Marco Bellini <marco@bellini.photo>"],
          cc: [],
          subject: "Re: Invoice 2026-114 for the Fjordline shoot",
        }),
      ],
    ]),
    [],
    NOW,
  );

  it("asks about an email due in the next 24 hours", () => {
    // 15:00 today to 9:00 tomorrow is 18 hours.
    const due = quitDue(tomorrow, NOW);
    expect(due).toHaveLength(1);
    expect(quitLine(due, NOW)).toBe(
      `1 email is scheduled for ${formatTime(at(1, 9))} tomorrow. It sends when you next open Moduo.`,
    );
    expect(quitItem(due[0]!)).toBe(
      "Re: Invoice 2026-114 for the Fjordline shoot, to Marco Bellini",
    );
  });

  it("asks about mail still in the undo window or waiting offline (W21)", () => {
    const waiting = buildOutbox(
      [
        item("o3", "d3", { state: "pending", notBeforeMs: NOW - 60_000, scheduledForMs: null }),
        item("o4", "d4", { state: "pending", notBeforeMs: NOW + 5_000, scheduledForMs: null }),
      ],
      new Map([
        ["d3", draft("d3")],
        ["d4", draft("d4")],
      ]),
      [],
      NOW,
    );
    expect(waiting.map((e) => e.kind).sort()).toEqual(["sending", "waiting"]);
    const due = quitDue([...waiting, ...tomorrow], NOW);
    // The unsent ones first, then the scheduled one.
    expect(due).toHaveLength(3);
    expect(due.slice(0, 2).every((e) => e.kind !== "scheduled")).toBe(true);
    expect(due.at(-1)!.kind).toBe("scheduled");
    expect(quitLine(due, NOW)).toBe(
      `2 emails haven't sent yet, and 1 is scheduled for ${formatTime(at(1, 9))} tomorrow. They send when you next open Moduo.`,
    );
    expect(quitLine(quitDue(waiting.slice(0, 1), NOW), NOW)).toBe(
      "1 email hasn't sent yet. It sends when you next open Moduo.",
    );
    expect(quitListLabel(due)).toBe("Emails not sent yet");
    expect(quitListLabel(quitDue(tomorrow, NOW))).toBe("Scheduled emails");
  });

  it("doesn't ask when nothing is due within 24 hours", () => {
    const monday = buildOutbox([item("o1", "d1")], new Map([["d1", draft("d1")]]), [], NOW);
    expect(quitDue(monday, NOW)).toEqual([]);
    // Nor about a failed send.
    const failed = buildOutbox(
      [],
      new Map(),
      [draft("d3", { lastError: "timed out", scheduledForMs: at(1, 9) })],
      NOW,
    );
    expect(quitDue(failed, NOW)).toEqual([]);
  });
});

describe("Share as a link from the Outbox (AC33)", () => {
  const evil = "<img src=x onerror=alert(1)>.pdf";
  const doc = draft("d9", {
    html: "<p>Hi Ana,</p>",
    text: "Hi Ana,",
    attachments: [{ id: "f1", filename: evil, contentType: "application/pdf", size: 1 }],
  }).doc;

  it("escapes the file's name and the link in the HTML; the text part stays plain", () => {
    const next = sharedLinkDoc(
      doc,
      { id: "f1", filename: evil },
      'https://moduo.app/f/a?x=1&y="2"',
    )!;
    expect(next.attachments).toEqual([]);
    expect(next.html).not.toContain("<img");
    expect(next.html).toContain("&lt;img src=x onerror=alert(1)&gt;.pdf");
    expect(next.html).toContain('href="https://moduo.app/f/a?x=1&amp;y=&quot;2&quot;"');
    expect(next.text).toBe(`Hi Ana,\n\n${evil}: https://moduo.app/f/a?x=1&y="2"`);
  });

  it("refuses a link that isn't http or https, changing nothing", () => {
    expect(sharedLinkDoc(doc, { id: "f1", filename: evil }, "javascript:alert(1)")).toBeNull();
    expect(sharedLinkDoc(doc, { id: "f1", filename: evil }, "data:text/html,x")).toBeNull();
    expect(sharedLinkDoc(doc, { id: "f1", filename: evil }, "not a url")).toBeNull();
  });
});

describe("an unconfirmed send (the engine's reconcile)", () => {
  it("says it may have gone out, counts as needing you, and keeps no time", () => {
    const [e] = buildOutbox(
      [
        item("o-u", "d-u", {
          state: "unconfirmed",
          scheduledForMs: null,
          notBeforeMs: NOW - 60_000,
        }),
      ],
      new Map(),
      [],
      NOW,
    );
    expect(e?.kind).toBe("unconfirmed");
    expect(e?.atMs).toBeNull();
    const facts = outboxFacts(e as V4OutboxEntry, NOW, false);
    expect(facts.chip).toEqual({ text: "May have gone out", tone: "warn" });
    expect(facts.snippet).toBe("Check Sent before you send it again");
    expect(outboxPlace([e as V4OutboxEntry]).failed).toBe(1);
  });
});

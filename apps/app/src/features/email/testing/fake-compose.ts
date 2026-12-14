// An in-memory compose port (MR-11) for stories and tests: drafts, the send
// outbox with its undo window, offline hold, failure back to Drafts and the
// unconfirmed send that waits for Resend or Discard, the same rules the Rust
// `mail::send` store follows.

import type {
  MailComposeEngine,
  MailDraftRow,
  MailOutboxItem,
} from "@/lib/runtime.types.mail-compose";

import { seedV4Outbox, V4_OUTBOX_SCENARIOS } from "./fake-compose-outbox";

const UNDO_CHOICES = [5, 10, 20, 30];

export type FakeComposeEngine = MailComposeEngine & {
  /** Sends every due outbox item (or fails it when `failNext`). */
  drain(): void;
  online: boolean;
  failNext: string | null;
  /** A draft made on another device or client appears (AC21). */
  serverDraft(row: MailDraftRow): void;
  sent: MailDraftRow[];
  /** The 2 s debounce elapsed: every local draft reaches the server (online only) and
   *  `draft_changed` fires with its server uid (AC10). */
  uploadDrafts(): void;
};

/** Compose lab states: a failed send back in Drafts, a queued send, a send the server may
 *  already have taken (unconfirmed), and files over the provider's limit waiting in the
 *  attach picker. */
export const FAKE_COMPOSE_SCENARIOS = [
  "sendFailed",
  "outbox",
  "tooBig",
  "sendFailedSize",
  "unconfirmed",
  // Mail v4 (MV4-4): the failed sends sit on the v4 world's Ana conversation, and
  // `uploadStall` holds a big file's staging at 43% (2a:composer-uploading).
  "v4",
  "uploadStall",
  // MV4-6: Sam's reply on Set aside failed to send (2a:aside-error).
  "asideFailed",
  // MV4-7 (v4): the Outbox's lab states (fake-compose-outbox.ts) and `#offline`'s reply
  // waiting for a connection (the port starts offline).
  ...V4_OUTBOX_SCENARIOS,
  "offline",
  // MV4-13: first run (no account), so offline holds nothing to send.
  "noAccount",
] as const;
export type FakeComposeScenario = (typeof FAKE_COMPOSE_SCENARIOS)[number];

export function isFakeComposeScenario(v: string): v is FakeComposeScenario {
  return (FAKE_COMPOSE_SCENARIOS as readonly string[]).includes(v);
}

const MB = 1024 * 1024;
/** The prototype's `tooBig` files: 31.4 MB together, over Gmail's 25 MB once encoded. */
const TOO_BIG = [
  { id: "att-shot-list", filename: "shot-list.pdf", size: Math.round(0.4 * MB) },
  { id: "att-moodboard", filename: "moodboard.pdf", size: Math.round(6.2 * MB) },
  { id: "att-raw", filename: "test-shoot-raw.zip", size: Math.round(24.8 * MB) },
];

export function createFakeCompose(
  opts: {
    now?: () => number;
    correspondents?: { name: string; email: string; count: number }[];
    sizeLimit?: number;
    /** The engine's `draft_changed` (the fixture mail engine re-emits it). */
    onDraftChanged?: (draftId: string, serverUid: number | null) => void;
    scenario?: FakeComposeScenario[];
  } = {},
): FakeComposeEngine {
  const now = opts.now ?? (() => Date.now());
  const drafts = new Map<string, MailDraftRow>();
  const outbox = new Map<string, MailOutboxItem>();
  const autoSend = !!opts.scenario?.includes("v4");
  let n = 0;
  let uid = 100;
  const engine: FakeComposeEngine = {
    online: true,
    failNext: null,
    sent: [],
    async saveDraft(input) {
      const id = input.draftId ?? `draft-${++n}`;
      const prev = drafts.get(id);
      drafts.set(id, {
        id,
        accountId: input.accountId,
        threadId: input.threadId,
        // A save after a failed send clears its reason (specs/mail-v3.md edge cases).
        doc: {
          ...input.doc,
          messageId: prev?.doc.messageId || `<${id}@moduo.local>`,
          lastError: null,
        },
        updatedAtMs: now(),
        // The edited copy is local until the next upload replaces the server's.
        serverUid: null,
        queued: prev?.queued ?? false,
      });
      return { draftId: id };
    },
    async listDrafts(accountId) {
      return [...drafts.values()]
        .filter((d) => !d.queued && (!accountId || d.accountId === accountId))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    },
    async getDraft(id) {
      return drafts.get(id) ?? null;
    },
    async discardDraft(id) {
      drafts.delete(id);
    },
    async queueSend({ draftId, undoSeconds }) {
      const d = drafts.get(draftId);
      if (!d) throw new Error("No such draft");
      const s = UNDO_CHOICES.includes(undoSeconds) ? undoSeconds : 10;
      const id = `out-${++n}`;
      d.queued = true;
      const sendAtMs = now() + s * 1000;
      outbox.set(id, {
        id,
        accountId: d.accountId,
        draftId,
        subject: d.doc.subject,
        to: d.doc.to,
        state: "pending",
        attempts: 0,
        lastError: null,
        notBeforeMs: sendAtMs,
      });
      return { outboxId: id, draftId, sendAtMs };
    },
    async undoSend(outboxId) {
      const item = outbox.get(outboxId);
      // A scheduled send undoes until it goes; a pending one inside its window or while
      // it waits offline (the engine's `undo_send` takes any pending row).
      const open =
        item?.state === "scheduled" ||
        (item?.state === "pending" && (now() < item.notBeforeMs || !engine.online));
      if (!item || !open) return { draftId: null };
      outbox.delete(outboxId);
      const d = item.draftId ? drafts.get(item.draftId) : null;
      if (d) d.queued = false;
      return { draftId: item.draftId };
    },
    async listOutbox(accountId) {
      // The v4 world sends what's due when it's read, standing in for the engine's tick.
      if (autoSend) engine.drain();
      return [...outbox.values()].filter((o) => !accountId || o.accountId === accountId);
    },
    async resendUnconfirmed(outboxId) {
      const item = outbox.get(outboxId);
      if (!item || item.state !== "unconfirmed") return false;
      outbox.set(outboxId, { ...item, state: "pending", lastError: null, notBeforeMs: now() });
      return true;
    },
    async discardUnconfirmed(outboxId) {
      const item = outbox.get(outboxId);
      if (!item || item.state !== "unconfirmed") return { draftId: null };
      outbox.delete(outboxId);
      if (item.draftId) drafts.delete(item.draftId);
      return { draftId: item.draftId };
    },
    async correspondents({ prefix, limit }) {
      const q = prefix.toLowerCase();
      return (opts.correspondents ?? [])
        .filter((c) => c.email.includes(q) || c.name.toLowerCase().includes(q))
        .slice(0, limit);
    },
    async sizeLimit() {
      return opts.sizeLimit ?? 25 * 1024 * 1024;
    },
    async stageAttachment() {
      return crypto.randomUUID();
    },
    // Mail v4: staging with progress. A big file moves at 20 MB a second; with
    // `uploadStall` it stops at 43% and never finishes (the uploading frame).
    stageAttachmentProgress(bytes, onProgress) {
      const total = bytes.byteLength;
      const stall = opts.scenario?.includes("uploadStall") && total > 8 * MB;
      if (total < 4 * MB && !stall) {
        onProgress(total);
        return Promise.resolve(crypto.randomUUID());
      }
      return new Promise((resolve) => {
        let loaded = 0;
        const step = () => {
          loaded = Math.min(total, loaded + 2 * MB);
          if (stall && loaded >= total * 0.43) {
            onProgress(Math.round(total * 0.43));
            return;
          }
          onProgress(loaded);
          if (loaded >= total) resolve(crypto.randomUUID());
          else setTimeout(step, 100);
        };
        setTimeout(step, 100);
      });
    },
    async scheduleSend({ draftId, sendAtMs }) {
      const d = drafts.get(draftId);
      if (!d) throw new Error("No such draft");
      const id = `out-${++n}`;
      d.queued = true;
      outbox.set(id, {
        id,
        accountId: d.accountId,
        draftId,
        subject: d.doc.subject,
        to: d.doc.to,
        state: "scheduled",
        attempts: 0,
        lastError: null,
        notBeforeMs: sendAtMs,
        scheduledForMs: sendAtMs,
      });
      return { outboxId: id, draftId, sendAtMs };
    },
    async shareAttachmentLink({ id, filename }) {
      return { url: `https://moduo.app/f/${id.slice(0, 8)}/${encodeURIComponent(filename)}` };
    },
    async pickAttachments() {
      return opts.scenario?.includes("tooBig") ? TOO_BIG.map((f) => ({ ...f })) : [];
    },
    drain() {
      if (!engine.online) return;
      for (const item of [...outbox.values()]) {
        // Never resent on its own: Resend or Discard is the user's call.
        if (item.state === "unconfirmed" || now() < item.notBeforeMs) continue;
        const d = item.draftId ? drafts.get(item.draftId) : null;
        outbox.delete(item.id);
        if (!d) continue;
        if (engine.failNext) {
          d.queued = false;
          // A scheduled send keeps its time on the draft ("Couldn't send at 9:00").
          d.doc = {
            ...d.doc,
            lastError: engine.failNext,
            scheduledForMs: item.scheduledForMs ?? null,
          };
          engine.failNext = null;
        } else {
          drafts.delete(d.id);
          engine.sent.push(d);
        }
      }
    },
    serverDraft(row) {
      drafts.set(row.id, row);
    },
    uploadDrafts() {
      if (!engine.online) return;
      for (const d of drafts.values()) {
        if (d.queued || d.serverUid !== null) continue;
        d.serverUid = ++uid;
        opts.onDraftChanged?.(d.id, d.serverUid);
      }
    },
  };
  const startOffline = applyComposeScenario(new Set(opts.scenario ?? []), drafts, outbox, now);
  if (startOffline) engine.online = false;
  return engine;
}

/** Seeds the scenario; true when the port starts offline (v4 `#offline`). */
function applyComposeScenario(
  scenario: Set<FakeComposeScenario>,
  drafts: Map<string, MailDraftRow>,
  outbox: Map<string, MailOutboxItem>,
  now: () => number,
): boolean {
  const base = {
    fromName: "Mike",
    fromAddr: "mike@gmail.test",
    cc: [],
    bcc: [],
    html: null,
    inReplyTo: null,
    references: [],
    attachments: [],
  };
  if (scenario.has("v4")) {
    applyV4ComposeScenario(scenario, drafts, now);
    return seedV4Outbox(scenario, drafts, outbox, now()).offline;
  }
  if (scenario.has("sendFailed")) {
    drafts.set("draft-failed", {
      id: "draft-failed",
      accountId: "acc-gmail",
      threadId: null,
      updatedAtMs: now() - 300_000,
      serverUid: 41,
      queued: false,
      doc: {
        ...base,
        messageId: "<draft-failed@moduo.local>",
        to: ["dana@northzone.tst"],
        subject: "Deck for Thursday",
        text: "Hi Dana, the deck is attached.",
        lastError: "The server refused the address dana@northzone.tst",
      },
    });
  }
  // specs/mail-improve.md MI-0: a send the server refused for size, with the file behind it.
  if (scenario.has("sendFailedSize")) {
    drafts.set("draft-failed-size", {
      id: "draft-failed-size",
      accountId: "acc-gmail",
      threadId: null,
      updatedAtMs: now() - 240_000,
      serverUid: 42,
      queued: false,
      doc: {
        ...base,
        messageId: "<draft-failed-size@moduo.local>",
        to: ["dana@northzone.tst"],
        subject: "Test shoot, raw files",
        text: "Hi Dana, the raw files from the test shoot.",
        attachments: [
          {
            id: "att-raw",
            filename: "test-shoot-raw v2.zip",
            contentType: "application/zip",
            size: Math.round(26.4 * MB),
          },
        ],
        lastError: "552 5.3.4 Message size exceeds fixed limit (attachment over 25 MB)",
      },
    });
  }
  if (scenario.has("unconfirmed")) {
    drafts.set("draft-unconfirmed", {
      id: "draft-unconfirmed",
      accountId: "acc-gmail",
      threadId: null,
      updatedAtMs: now() - 600_000,
      serverUid: null,
      queued: true,
      doc: {
        ...base,
        messageId: "<draft-unconfirmed@moduo.local>",
        to: ["dana@northzone.tst"],
        subject: "Invoice 0142",
        text: "Hi Dana, the invoice is attached.",
        lastError: null,
      },
    });
    outbox.set("out-unconfirmed", {
      id: "out-unconfirmed",
      accountId: "acc-gmail",
      draftId: "draft-unconfirmed",
      subject: "Invoice 0142",
      to: ["dana@northzone.tst"],
      state: "unconfirmed",
      attempts: 0,
      lastError: "connection reset after the message body",
      notBeforeMs: now(),
    });
  }
  if (scenario.has("outbox")) {
    drafts.set("draft-outbox", {
      id: "draft-outbox",
      accountId: "acc-gmail",
      threadId: null,
      updatedAtMs: now(),
      serverUid: null,
      queued: true,
      doc: {
        ...base,
        messageId: "<draft-outbox@moduo.local>",
        to: ["ana@acme.test"],
        subject: "Pilot terms, signed",
        text: "Signed copy attached.",
        lastError: null,
      },
    });
    outbox.set("out-scenario", {
      id: "out-scenario",
      accountId: "acc-gmail",
      draftId: "draft-outbox",
      subject: "Pilot terms, signed",
      to: ["ana@acme.test"],
      state: "pending",
      attempts: 1,
      lastError: null,
      notBeforeMs: now(),
    });
  }
  return false;
}

/** The v4 world's failed reply to Ana (#send-failed, 2a:composer-poppedfail): the
 *  42 MB print file over Google's limit, or Google not answering. */
function applyV4ComposeScenario(
  scenario: Set<FakeComposeScenario>,
  drafts: Map<string, MailDraftRow>,
  now: () => number,
) {
  seedAsideDraft(scenario, drafts, now);
  const size = scenario.has("sendFailedSize");
  if (!size && !scenario.has("sendFailed")) return;
  const body = "Hi Ana,\n\nTwo crops attached: square for social, wide for the terminal screens.";
  drafts.set("draft-v4-failed", {
    id: "draft-v4-failed",
    accountId: "acc-northwind",
    threadId: "v4:t1",
    updatedAtMs: now() - 120_000,
    serverUid: 51,
    queued: false,
    doc: {
      messageId: "<draft-v4-failed@moduo.local>",
      fromName: "Maciej",
      fromAddr: "maciej@northwind.studio",
      to: ["Ana Ruiz <ana@fjordline.example>"],
      cc: [],
      bcc: [],
      subject: "Re: Spring campaign: hero photos and the launch date",
      text: body,
      html: `<p>Hi Ana,</p><p><br></p><p>Two crops attached: square for social, wide for the terminal screens.</p>`,
      inReplyTo: "<v4-t1-last@fjordline.example>",
      references: ["<v4-t1-last@fjordline.example>"],
      attachments: size
        ? [
            {
              id: "att-v4-print",
              filename: "harbour-wide-print.tif",
              contentType: "image/tiff",
              size: 42 * MB,
            },
          ]
        : [],
      lastError: size
        ? "552 5.3.4 Message size exceeds fixed limit (attachment over 25 MB)"
        : "Connection timed out: the server didn't answer",
    },
  });
}

/** Set aside's first card (`#set-aside`): the reply to Sam saved as a draft; with
 *  `asideFailed` its send failed (2a:aside-error). */
function seedAsideDraft(
  scenario: Set<FakeComposeScenario>,
  drafts: Map<string, MailDraftRow>,
  now: () => number,
) {
  const text = "Hi Sam, happy to. Pick any hour here: moduo.app/b/northwind/rebrand";
  drafts.set("draft-v4-aside", {
    id: "draft-v4-aside",
    accountId: "acc-northwind",
    threadId: "v4:a1",
    updatedAtMs: now() - 900_000,
    serverUid: 52,
    queued: false,
    doc: {
      messageId: "<draft-v4-aside@moduo.local>",
      fromName: "Maciej",
      fromAddr: "maciej@northwind.studio",
      to: ["Sam Oduya <sam@harbourbank.example>"],
      cc: [],
      bcc: [],
      subject: "Re: Can we meet next week about the rebrand?",
      text,
      html: `<p>${text}</p>`,
      inReplyTo: "<v4-a1.1@v4.moduo.test>",
      references: ["<v4-a1.1@v4.moduo.test>"],
      attachments: [],
      lastError: scenario.has("asideFailed")
        ? "Connection timed out: the server didn't answer"
        : null,
    },
  });
}

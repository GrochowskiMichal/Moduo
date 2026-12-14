/**
 * The rebuilt engine's compose port (specs/mail-rebuild.md decision 13, MR-11).
 *
 * Drafts are local rows saved on every change; the engine uploads them to the
 * server Drafts folder after the 2 s debounce (APPEND, previous copy deleted).
 * Send moves a draft into the persistent outbox with `not_before = now + undo`;
 * Undo inside the window hands the draft back. Shapes mirror the Rust
 * `mail::send` types (`DraftDoc`, `DraftRow`, `SendHandle`, `OutboxItem`).
 */

import type { MailOutboxState } from "@contracts/mail";

export type MailOutAttachment = {
  filename: string;
  contentType: string;
  /** Opaque staging id from `stageAttachment`/`pickAttachments`; never a file path. */
  id: string;
  size?: number;
  /**
   * Mail v4 (MV4-4): an image shown inline in the body, which the HTML names as
   * `cid:{contentId}`. The engine must send it as an inline part (Content-ID,
   * multipart/related); until it does, it goes out as an ordinary attachment.
   */
  contentId?: string;
};

export type MailDraftDoc = {
  messageId: string;
  fromName: string | null;
  fromAddr: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  html: string | null;
  inReplyTo: string | null;
  references: string[];
  attachments: MailOutAttachment[];
  calendarReply?: string | null;
  /** Why the last send failed (set when a failure returns it to Drafts, AC22). */
  lastError: string | null;
  /**
   * Mail v4 (MV4-7, optional): a scheduled send that failed back to Drafts keeps the
   * time it was due, for "Couldn't send at 9:00". Null or absent for a plain send.
   */
  scheduledForMs?: number | null;
};

export type MailDraftRow = {
  id: string;
  accountId: string;
  threadId: string | null;
  doc: MailDraftDoc;
  updatedAtMs: number;
  serverUid: number | null;
  queued: boolean;
};

export type MailSendHandle = { outboxId: string; draftId: string; sendAtMs: number };

export type MailOutboxItem = {
  id: string;
  accountId: string;
  draftId: string | null;
  subject: string;
  to: string[];
  /** `scheduled` (Mail v4 Send later, MV4-7) comes only from an engine with
   *  `scheduleSend`; it joins `MAIL_OUTBOX_STATES` (and the Rust mirror) when the
   *  engine lane adds it (specs/mail-v4.md, Engine and server lane). */
  state: MailOutboxState | "scheduled";
  attempts: number;
  lastError: string | null;
  notBeforeMs: number;
  /**
   * Mail v4 (MV4-7, optional): the time picked with Send later, kept while retries
   * move `notBeforeMs`, for the Outbox's "Sends Mon 1 Dec, 9:00" and the late note.
   * Null or absent for a plain send (the undo window, or waiting offline).
   */
  scheduledForMs?: number | null;
};

export type MailSaveDraftInput = {
  /** Omit to create a new draft. */
  draftId?: string | null;
  accountId: string;
  threadId: string | null;
  doc: MailDraftDoc;
};

export type MailComposeEngine = {
  /** Local save; returns the draft id. The server upload follows after the debounce. */
  saveDraft(input: MailSaveDraftInput): Promise<{ draftId: string }>;
  listDrafts(accountId?: string | null): Promise<MailDraftRow[]>;
  getDraft(draftId: string): Promise<MailDraftRow | null>;
  discardDraft(draftId: string): Promise<void>;
  /** Queues the draft with the undo window (seconds; snapped to 5/10/20/30). */
  queueSend(input: { draftId: string; undoSeconds: number }): Promise<MailSendHandle>;
  /** Inside the window: cancels and returns the draft id to reopen (Edit). */
  undoSend(outboxId: string): Promise<{ draftId: string | null }>;
  listOutbox(accountId?: string | null): Promise<MailOutboxItem[]>;
  /** An `unconfirmed` send goes out again (the user's call); false when it isn't unconfirmed. */
  resendUnconfirmed(outboxId: string): Promise<boolean>;
  /** Drops an `unconfirmed` send and its draft; nothing is sent. */
  discardUnconfirmed(outboxId: string): Promise<{ draftId: string | null }>;
  /** Recipient autocomplete source: correspondents with how often you mailed them. */
  correspondents(input: {
    prefix: string;
    limit: number;
  }): Promise<{ name: string; email: string; count: number }[]>;
  /** The provider's send size limit in bytes (Rust `size_limit`). */
  sizeLimit(accountId: string): Promise<number>;
  /** Copies dropped/pasted bytes into the engine's staging dir; returns the opaque id. */
  stageAttachment(bytes: Uint8Array): Promise<string>;
  /** Opens the native file picker (in the engine) and stages the chosen files. */
  pickAttachments(): Promise<{ id: string; filename: string; size: number }[]>;
  /** Drains `mailto:` URLs macOS handed the app (AC24 deep link), oldest first. */
  takeMailto?(): Promise<string[]>;
  /** Fires when a new `mailto:` deep link is waiting; returns the unsubscribe. */
  onMailto?(cb: () => void): () => void;
  /**
   * Mail v4 Send later (MV4-4 picker, MV4-7 Outbox): queues the draft to send at
   * `sendAtMs` from this computer (it waits in the Outbox; Undo before then hands
   * the draft back through `undoSend`). Absent: the composer offers no Send later.
   */
  scheduleSend?(input: { draftId: string; sendAtMs: number }): Promise<MailSendHandle>;
  /**
   * Mail v4 failed send (B7): uploads a staged attachment and answers a link to it,
   * for "Share as a link" when a file is over the provider's limit. Absent: the
   * banner offers only Remove attachment.
   */
  shareAttachmentLink?(input: {
    accountId: string;
    id: string;
    filename: string;
  }): Promise<{ url: string }>;
  /**
   * Mail v4 uploading (2a:composer-uploading): `stageAttachment` with progress, for
   * the per-file bar ("18 of 42 MB"). Absent: the file shows without a bar until staged.
   */
  stageAttachmentProgress?(
    bytes: Uint8Array,
    onProgress: (loaded: number) => void,
  ): Promise<string>;
};

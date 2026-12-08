// The compose session (AC20–AC22): one compose is active at a time; switching
// to another saves the first as a draft. Every change saves the draft locally
// (the engine uploads it to the server Drafts folder after its 2 s debounce).
// Send queues it with the undo window; Undo cancels and reopens it, Edit does
// the same, and Done-on-send marks the thread Done when replying from the inbox.
// Where it renders follows from the compose (specs/mail-v3.md decision 17): a
// reply sits under its conversation, everything else fills the reader column.

import type {
  MailComposeEngine,
  MailDraftDoc,
  MailSendHandle,
} from "@/lib/runtime.types.mail-compose";

import { addressEmail, htmlToPlainText } from "../compose";
import { splitEntries } from "./address-list";
import { rememberSentReminder, takeSentReminder } from "./follow-up";
import { type ComposeQuote, splitQuote } from "./quote";
import { checkSendSize, type SendLimit } from "./size-limit";

export type ComposeKind = "new" | "reply" | "reply-all" | "forward";
/** The draft's save stage (AC10): not saved yet, on this Mac, or in the server's Drafts. */
export type DraftSaved = "none" | "local" | "server";

export type ComposeState = {
  key: string;
  kind: ComposeKind;
  accountId: string;
  threadId: string | null;
  draftId: string | null;
  fromAddr: string;
  fromName: string | null;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  bodyHtml: string;
  inReplyTo: string | null;
  references: string[];
  attachments: MailDraftDoc["attachments"];
  followUp: number | null;
  /** Opened from the inbox: Done-on-send applies (E48). */
  fromInbox: boolean;
  /** "Also mark the email Done" for this compose; null follows Settings (Done on send). */
  doneOnSend: boolean | null;
  lastError: string | null;
  saved: DraftSaved;
  /** Mail v4: the plain-text part, written from the editor's tree (else read from the HTML). */
  bodyText?: string | null;
  /** Mail v4: the addresses the replied-to email was sent to (the From picker's "sent to this"). */
  addressedTo?: string[];
  /** Mail v4: Contacts groups picked as recipients, shown as one chip over their addresses. */
  groups?: ComposeGroup[];
  /** Mail v4: the Bcc addresses the From address adds by itself (16 b). */
  autoBcc?: string[];
  /** Mail v4: opened by itself (a failed reply reopening), so it doesn't take the keys. */
  quiet?: boolean;
  /** Mail v4's Set aside card (MV4-6): closing it saves only after a change, however it
   *  closes, so walking the cards leaves no empty drafts and a failed draft keeps its reason. */
  saveOnlyIfChanged?: boolean;
  /** Mail v4: the original under a reply or a forward, sent after the signature (W2). */
  quote?: ComposeQuote | null;
  /** Mail v4: a one-line note under the body ("Attachments from the original aren't included."). */
  notice?: string | null;
  /** Mail v4: bumped to put the caret back in an open compose (r on a conversation whose
   *  reply is already open), without saving. */
  focusSeq?: number;
};

/** A Contacts group as a recipient (16 b): its addresses sit in `to` (or `cc`). */
export type ComposeGroup = {
  id: string;
  name: string;
  field: "to" | "cc";
  members: { name: string; email: string }[];
};

export type ComposeOpenSpec = Omit<
  ComposeState,
  "key" | "draftId" | "followUp" | "lastError" | "doneOnSend" | "saved"
> & {
  draftId?: string | null;
  lastError?: string | null;
};

/** A reply renders under its conversation; a new message or a forward fills the reader column. */
export function composePlacement(s: Pick<ComposeState, "threadId">): "inline" | "column" {
  return s.threadId ? "inline" : "column";
}

export type ComposeDeps = {
  port: MailComposeEngine;
  settings: () => { undoSeconds: number; doneOnSend: boolean };
  /** Marks the thread Done (through the shell, so the list advances like `e`). May
   *  answer with how to undo it: undoing the send then brings the thread back too. */
  markDone: (threadId: string) => Promise<unknown> | void;
  /** Undo send reopened a reply: the page selects and opens its thread again. */
  onReopen?: (threadId: string) => void;
  /** Records the follow-up reminder on the thread; null clears it. */
  setFollowUp?: (threadId: string, dueMs: number | null) => Promise<unknown> | void;
  /** The thread's reminder now, so taking a send back can put it back (call 157). */
  followUpOf?: (threadId: string) => Promise<number | null>;
  /** Shows the undo-send toast; the callbacks are its Undo and Edit buttons. */
  showSent?: (
    handle: MailSendHandle,
    actions: { undo: () => void; edit: () => void },
    info: SentInfo,
  ) => void;
  /** Mail v4 Send later (MV4-7): says when it goes; Undo hands the draft back open. */
  showScheduled?: (handle: MailSendHandle, actions: { undo: () => void }) => void;
};

/** What the send did besides queueing, for the undo-send toast's copy (spec §5). */
export type SentInfo = {
  kind: ComposeKind;
  to: string;
  threadId: string | null;
  markedDone: boolean;
  followUpMs: number | null;
  /** The account it sends from: offline, the toast says it waits in the Outbox (W16). */
  accountId?: string;
};

export type SendResult = { ok: true; handle: MailSendHandle } | { ok: false; reason: string };

let seq = 0;

const ALREADY_SENT = "It's already in the Outbox.";

/** A display name the address header can carry as it is; otherwise it's quoted. */
const PLAIN_NAME = /^[\p{L}\p{N} !#$%&'*+\-/=?^_`{|}~]+$/u;

/**
 * A recipient field's entries as the engine sends them (W9): "Ana Ruiz <ana@x>" keeps
 * its name (quoted when it holds a dot or another special), a bare address stays bare,
 * and an entry with no address in it is dropped here (`badRecipient` stops Send first).
 */
export function recipientList(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const entry of splitEntries(raw ?? "")) {
    const email = addressEmail(entry);
    if (!email) continue;
    const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(entry);
    const name = m?.[1]?.trim() ?? "";
    // A bare address goes as before (lower-cased); a named one keeps its name.
    if (!m || !name) {
      out.push(email);
      continue;
    }
    const addr = m[2]!.trim();
    out.push(PLAIN_NAME.test(name) ? `${name} <${addr}>` : `"${name}" <${addr}>`);
  }
  return out;
}

/** The first entry Send can't read as an address ("ana", "ana@"), or null. */
export function badRecipient(s: Pick<ComposeState, "to" | "cc" | "bcc">): string | null {
  for (const field of [s.to, s.cc, s.bcc]) {
    const bad = splitEntries(field ?? "").find((e) => !addressEmail(e));
    if (bad) return bad;
  }
  return null;
}

export function toDraftDoc(s: ComposeState): MailDraftDoc {
  const text = s.bodyText ?? htmlToPlainText(s.bodyHtml);
  // The quoted original goes after what you wrote and the signature (W2, W8).
  const quote = s.quote ?? null;
  return {
    messageId: "",
    fromName: s.fromName,
    fromAddr: s.fromAddr,
    to: recipientList(s.to),
    cc: recipientList(s.cc),
    bcc: recipientList(s.bcc),
    subject: s.subject,
    text: quote ? `${text}\n\n${quote.text}` : text,
    html: quote ? `${s.bodyHtml}${quote.html}` : s.bodyHtml,
    inReplyTo: s.inReplyTo,
    references: s.references,
    attachments: s.attachments,
    lastError: null,
  };
}

function recipientCount(s: ComposeState): number {
  return recipientList(s.to).length + recipientList(s.cc).length + recipientList(s.bcc).length;
}

/** What stops a send before it saves: no one to send to, or an entry that isn't an address. */
function sendBlocker(s: ComposeState): string | null {
  const bad = badRecipient(s);
  if (bad) return `"${bad}" isn't an email address.`;
  if (recipientCount(s) === 0) return "Add a recipient.";
  return null;
}

/** A spec whose HTML carries a saved quote (a reopened reply or forward) gets it split off. */
function withQuote<T extends { bodyHtml: string; quote?: ComposeQuote | null }>(spec: T): T {
  if (spec.quote) return spec;
  const { body, quote } = splitQuote(spec.bodyHtml);
  return quote ? { ...spec, bodyHtml: body, quote } : spec;
}

export function createComposeSession(deps: ComposeDeps) {
  let active: ComposeState | null = null;
  let saving: Promise<void> = Promise.resolve();
  // Compose key → its draft id, so a save queued before the first one answered
  // updates that draft instead of making another.
  const ids = new Map<string, string>();
  // Drafts the Outbox took (Send now, Retry now, Edit, Delete) or this session sent:
  // never saved again from here, so a stale compose can't bring one back (W3).
  const gone = new Set<string>();
  // Drafts discarded with Undo still showing: deleted when the toast goes, unless they're
  // opened, adopted or taken by the Outbox first (W23).
  const discarding = new Set<string>();
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const l of listeners) l();
  };

  function save(state: ComposeState): Promise<void> {
    const run = saving.then(async () => {
      const known = state.draftId ?? ids.get(state.key) ?? null;
      if (known && gone.has(known)) return;
      const { draftId } = await deps.port.saveDraft({
        draftId: known,
        accountId: state.accountId,
        threadId: state.threadId,
        doc: toDraftDoc(state),
      });
      ids.set(state.key, draftId);
      state.draftId = draftId;
      // The local copy is newer than the server's until the next upload (AC10).
      if (active?.key === state.key) {
        active = { ...active, draftId, saved: "local" };
        emit();
      }
    });
    saving = run.catch((error) => {
      console.warn("[mail] draft save failed:", error);
    });
    return saving;
  }

  // Another account's alias (AC29): the draft belongs to the account it was
  // saved under (its upload, size check and send read that account), so the old
  // draft is discarded (the engine deletes its server Drafts copy) and the next
  // save makes a new one under the new account.
  function moveAccount(state: ComposeState) {
    const key = state.key;
    const known = state.draftId;
    state.draftId = null;
    const pending = saving.then(async () => {
      // A save queued before the switch may have answered since: its id is the old draft.
      const old = ids.get(key) ?? known;
      ids.delete(key);
      if (active?.key === key) active.draftId = null;
      if (old) await deps.port.discardDraft(old);
    });
    saving = pending.catch((error) => {
      console.warn("[mail] discarding the old account's draft failed:", error);
    });
  }

  // The compose changed since it opened (an update): `saveOnlyIfChanged` reads it.
  let changedKey: string | null = null;

  async function close(opts: { keepDraft: boolean }) {
    const prev = active;
    if (!prev) return;
    active = null;
    emit();
    if (opts.keepDraft && prev.saveOnlyIfChanged && changedKey !== prev.key) return;
    if (opts.keepDraft) await save(prev);
    else {
      await saving;
      const id = prev.draftId ?? ids.get(prev.key);
      // A draft the Outbox holds isn't this compose's to delete.
      if (id && !gone.has(id)) await deps.port.discardDraft(id);
    }
  }

  /** What "Also mark the email Done" starts as: Done on send, for a reply opened from the inbox. */
  function defaultDoneOnSend(s: ComposeState): boolean {
    return Boolean(s.threadId && s.fromInbox && s.kind !== "new" && deps.settings().doneOnSend);
  }

  /** Arms the compose's "Remind me if no reply" as the email goes, remembering the
   *  conversation's reminder from before for the send's Undo (call 157). A reminder due
   *  before a Send later goes would come due unsent, so it isn't set. */
  async function armFollowUp(s: ComposeState, handle: MailSendHandle, sendAtMs?: number) {
    const set = deps.setFollowUp;
    const threadId = s.threadId;
    const due = s.followUp;
    if (!threadId || !due || !set) return;
    if (sendAtMs !== undefined && due <= sendAtMs) return;
    const before = deps.followUpOf ? await deps.followUpOf(threadId).catch(() => null) : null;
    await set(threadId, due);
    rememberSentReminder(handle.draftId, {
      undo: async () => void (await set(threadId, before)),
      redo: async () => void (await set(threadId, due)),
    });
  }

  async function finishSend(s: ComposeState, handle: MailSendHandle, done?: boolean) {
    gone.add(handle.draftId);
    await armFollowUp(s, handle);
    const markedDone = Boolean(
      s.threadId && s.kind !== "new" && (done ?? s.doneOnSend ?? defaultDoneOnSend(s)),
    );
    const undoDone = markedDone && s.threadId ? await deps.markDone(s.threadId) : undefined;
    const reopen = async () => {
      const { draftId } = await deps.port.undoSend(handle.outboxId);
      if (!draftId) return;
      await takeSentReminder(draftId)
        ?.undo()
        .catch(() => undefined);
      if (active) await close({ keepDraft: true });
      // The send took the thread Done: it comes back, then the reply opens on it.
      if (typeof undoDone === "function") await (undoDone as () => Promise<unknown>)();
      gone.delete(draftId);
      active = { ...s, key: `compose-${++seq}`, draftId, saved: "local" };
      if (s.threadId) deps.onReopen?.(s.threadId);
      emit();
    };
    deps.showSent?.(
      handle,
      { undo: () => void reopen(), edit: () => void reopen() },
      {
        kind: s.kind,
        to: s.to,
        threadId: s.threadId,
        markedDone,
        followUpMs: s.threadId ? s.followUp : null,
        accountId: s.accountId,
      },
    );
  }

  return {
    get active() {
      return active;
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** Opens a compose; an active one is saved as a draft first (AC20). */
    async open(spec: ComposeOpenSpec): Promise<ComposeState> {
      if (active) await close({ keepDraft: true });
      if (spec.draftId) {
        gone.delete(spec.draftId);
        discarding.delete(spec.draftId);
      }
      active = {
        ...withQuote(spec),
        key: `compose-${++seq}`,
        draftId: spec.draftId ?? null,
        followUp: null,
        doneOnSend: null,
        lastError: spec.lastError ?? null,
        saved: spec.draftId ? "local" : "none",
      };
      emit();
      return active;
    },
    /** Every change saves the draft locally (AC21). */
    update(patch: Partial<ComposeState>): Promise<void> {
      if (!active) return Promise.resolve();
      changedKey = active.key;
      if (patch.accountId && patch.accountId !== active.accountId) moveAccount(active);
      Object.assign(active, patch);
      active = { ...active };
      emit();
      return save(active);
    },
    /** The engine's `draft_changed` with a server uid: the open draft reached Drafts (AC10). */
    markUploaded(draftId: string) {
      if (!active) return;
      if (active.draftId !== draftId && ids.get(active.key) !== draftId) return;
      active = { ...active, saved: "server" };
      emit();
    },
    defaultDoneOnSend,
    /** "Remind me if no reply" can be set: the engine records follow-ups (Mail v4, call 157). */
    canFollowUp: Boolean(deps.setFollowUp),
    /** Esc / switching away keeps the draft; Discard drops it. */
    close,
    /**
     * Mail v4 pop-out (24 a): hands the active compose over to another session (the
     * popped-out window's, or back) once its saves have landed, without saving or
     * discarding it again. Answers the state to open there, with its draft id.
     */
    async release(): Promise<ComposeState | null> {
      const prev = active;
      if (!prev) return null;
      await save(prev);
      await saving;
      // What was typed while the save ran is part of the hand-over.
      const latest = active?.key === prev.key ? active : prev;
      if (latest !== prev) await save(latest);
      active = null;
      emit();
      return { ...latest, draftId: latest.draftId ?? ids.get(latest.key) ?? null };
    },
    /** Mail v4 Send later (⌘⇧L): queues the draft for `sendAtMs` through `scheduleSend`. */
    async schedule(sendAtMs: number): Promise<SendResult> {
      const s = active;
      if (!s) return { ok: false, reason: "Nothing to send." };
      if (!deps.port.scheduleSend) return { ok: false, reason: "Send later isn't available here." };
      const blocker = sendBlocker(s);
      if (blocker) return { ok: false, reason: blocker };
      if (s.draftId && gone.has(s.draftId)) return { ok: false, reason: ALREADY_SENT };
      await save(s);
      await saving;
      if (!s.draftId) return { ok: false, reason: "The draft couldn't be saved." };
      const handle = await deps.port.scheduleSend({ draftId: s.draftId, sendAtMs });
      gone.add(handle.draftId);
      // A reminder set before Send later rides with it, as with Send (call 157).
      await armFollowUp(s, handle, sendAtMs);
      active = null;
      emit();
      const reopen = async () => {
        const { draftId } = await deps.port.undoSend(handle.outboxId);
        if (!draftId) return;
        await takeSentReminder(draftId)
          ?.undo()
          .catch(() => undefined);
        if (active) await close({ keepDraft: true });
        gone.delete(draftId);
        active = { ...s, key: `compose-${++seq}`, draftId, saved: "local" };
        if (s.threadId) deps.onReopen?.(s.threadId);
        emit();
      };
      deps.showScheduled?.(handle, { undo: () => void reopen() });
      return { ok: true, handle };
    },
    /** Mail v4: reopens a compose handed back by `release` (or a scheduled send's Undo). */
    async adopt(state: ComposeState): Promise<ComposeState> {
      if (active) await close({ keepDraft: true });
      if (state.draftId) {
        gone.delete(state.draftId);
        discarding.delete(state.draftId);
        ids.set(state.key, state.draftId);
      }
      active = { ...state };
      emit();
      return active;
    },
    flush: () => saving,
    /** r on a conversation whose reply is open: the caret goes back into it, nothing saved. */
    focus() {
      if (!active) return;
      active = { ...active, focusSeq: (active.focusSeq ?? 0) + 1 };
      emit();
    },
    /**
     * The Outbox took this draft (Send now, Retry now, Change time, Edit, Delete): a
     * compose still holding it closes without saving or discarding it, and the session
     * won't save that draft id again until it's opened anew (W3).
     */
    async taken(draftId: string) {
      // Let the saves already queued land first, so the Outbox sends the last keystrokes.
      await saving;
      gone.add(draftId);
      discarding.delete(draftId);
      if (active && (active.draftId === draftId || ids.get(active.key) === draftId)) {
        active = null;
        emit();
      }
    },
    /** A draft discarded with its Undo still showing: `r` doesn't resume it (W23). */
    isDiscarding: (draftId: string) => discarding.has(draftId),
    /**
     * Discard draft with Undo (W23): the compose closes now; `commit` deletes the draft
     * (the toast closing without Undo), `restore` opens it again as it was. A draft
     * opened, adopted or taken by the Outbox meanwhile is settled: neither touches it.
     */
    async discard(): Promise<{ restore: () => Promise<void>; commit: () => Promise<void> } | null> {
      const prev = active;
      if (!prev) return null;
      active = null;
      emit();
      await saving;
      const id = prev.draftId ?? ids.get(prev.key) ?? null;
      if (id) discarding.add(id);
      let settled = false;
      // Still waiting on this toast (not opened, adopted or taken since).
      const pending = () => !id || discarding.has(id);
      return {
        restore: async () => {
          if (settled) return;
          settled = true;
          if (!pending()) return;
          if (id) discarding.delete(id);
          if (active) await close({ keepDraft: true });
          const key = `compose-${++seq}`;
          if (id) ids.set(key, id);
          active = { ...prev, key, draftId: id, saved: id ? "local" : "none" };
          if (prev.threadId) deps.onReopen?.(prev.threadId);
          emit();
        },
        commit: async () => {
          if (settled) return;
          settled = true;
          if (id && discarding.delete(id)) await deps.port.discardDraft(id);
        },
      };
    },
    /** Sends; `done` (⌘⇧↩, Send & Done) marks the thread Done whatever the box says. */
    async send(
      limit?: number | SendLimit | null,
      opts: { done?: boolean } = {},
    ): Promise<SendResult> {
      const s = active;
      if (!s) return { ok: false, reason: "Nothing to send." };
      const blocker = sendBlocker(s);
      if (blocker) return { ok: false, reason: blocker };
      if (s.draftId && gone.has(s.draftId)) return { ok: false, reason: ALREADY_SENT };
      if (limit) {
        const size = checkSendSize(s.attachments, new Blob([s.bodyHtml]).size, limit);
        if (!size.ok) return { ok: false, reason: size.message };
      }
      await save(s);
      await saving;
      if (!s.draftId) return { ok: false, reason: "The draft couldn't be saved." };
      const handle = await deps.port.queueSend({
        draftId: s.draftId,
        undoSeconds: deps.settings().undoSeconds,
      });
      active = null;
      emit();
      await finishSend(s, handle, opts.done);
      return { ok: true, handle };
    },
  };
}

export type ComposeSession = ReturnType<typeof createComposeSession>;

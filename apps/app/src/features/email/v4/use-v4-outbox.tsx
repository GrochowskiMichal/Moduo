// Mail v4's Outbox on the page (specs/mail-v4.md §6, 17 b, 55 a; #outbox, #quit,
// 2a:outbox-failed): reads the compose port (the outbox and the drafts whose send
// failed), hands the shell its rows and the left panel its place, opens an entry in
// the reader, and runs Send now, Change time, Retry now, Edit and Delete. It also confirms a
// Send later with Undo and holds the quit question. Runs either way; off, it's idle.

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { quitWindow, WINDOW_CLOSE_REQUEST } from "@/components/app/window-buttons";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import type {
  MailComposeEngine,
  MailDraftRow,
  MailSendHandle,
} from "@/lib/runtime.types.mail-compose";
import type { MailAccount, MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { UNDO_TOAST_MS, undoToast } from "@/lib/undo-toast";

import { rememberSentReminder, type SentReminder, takeSentReminder } from "../compose/follow-up";
import type { ComposeDeps, ComposeSession } from "../compose/session";
import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { KEYED_TOAST } from "../ui/mail-toast";
import { keyText } from "./keys-platform";
import type { MailRowExtras } from "./list-model";
import {
  buildOutbox,
  isOutboxRowId,
  outboxExtras,
  outboxNote,
  outboxPlace,
  outboxRow,
  quitDue,
  sendsText,
  sharedLinkDoc,
  type V4OutboxEntry,
} from "./outbox-model";
import { V4OutboxReader } from "./outbox-reader";
import { V4QuitDialog } from "./quit-dialog";
import type { V4ReaderSlot } from "./use-v4-reader";

export type V4OutboxState = {
  /** The left panel's place: shown while it holds mail, "1 failed" in amber. */
  place: { count: number; failed: number };
  rows: MailThreadRow[];
  extras: Readonly<Record<string, MailRowExtras>>;
  loaded: boolean;
  /** The place's one note above its rows ("Sends while Moduo is open on this computer")
   *  while it holds a scheduled email, instead of on every row (D11). */
  note?: string | null;
};

const EMPTY: V4OutboxState = {
  place: { count: 0, failed: 0 },
  rows: [],
  extras: {},
  loaded: false,
  note: null,
};

/** The outbox, its drafts and the failed drafts, read in one go. */
async function readOutbox(port: MailComposeEngine, nowMs: number): Promise<V4OutboxEntry[]> {
  const items = await port.listOutbox();
  const [drafts, ...queued] = await Promise.all([
    port.listDrafts(),
    ...items.map((i) => (i.draftId ? port.getDraft(i.draftId) : Promise.resolve(null))),
  ]);
  const byId = new Map<string, MailDraftRow>();
  for (const d of queued) if (d) byId.set(d.id, d);
  return buildOutbox(
    items,
    byId,
    drafts.filter((d) => d.doc.lastError),
    nowMs,
  );
}

/** When to read again: the next scheduled send's time, or soon while one is sending. */
function nextReadIn(entries: readonly V4OutboxEntry[], nowMs: number): number | null {
  let next: number | null = null;
  for (const e of entries) {
    const at = e.kind === "scheduled" ? e.atMs : e.kind === "sending" ? nowMs + 2_000 : null;
    if (at !== null && (next === null || at < next)) next = at;
  }
  if (next === null) return null;
  return Math.min(60_000, Math.max(1_000, next - nowMs + 500));
}

const errText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;

export type UseV4OutboxArgs = {
  enabled: boolean;
  port: MailComposeEngine | null;
  session: ComposeSession | null;
  /** The popped-out draft's session: an action that takes its draft closes it too (W3). */
  popSession?: ComposeSession | null;
  /** Changes when the engine's outbox or threads changed. */
  refreshKey: string;
  now: () => number;
  accounts: readonly MailAccount[];
  undoSeconds: () => number;
  /** Edit: the draft opens in the composer (a reply under its conversation). */
  openDraft: (draft: MailDraftRow) => void;
  /** The page's undo-send toast (its Undo and the undo key, ⌘Z, take the send back). */
  showSent: NonNullable<ComposeDeps["showSent"]>;
  /** The page's undo key (⌘Z) answers this toast first while it shows (Delete's, 92). */
  track?: (id: string | number, untilMs: number, undo: () => void) => void;
};

export function useV4Outbox(a: UseV4OutboxArgs) {
  const { enabled, port, session, refreshKey } = a;
  const [read, setEntries] = useState<V4OutboxEntry[] | null>(null);
  // Failed sends deleted with their Undo still showing: hidden until the toast goes (92).
  const [deleting, setDeleting] = useState<ReadonlySet<string>>(() => new Set());
  const entries = useMemo(
    () => (read && deleting.size ? read.filter((e) => !deleting.has(e.id)) : read),
    [read, deleting],
  );
  const hide = (id: string, on: boolean) =>
    setDeleting((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const [bump, setBump] = useState(0);
  const refresh = () => setBump((n) => n + 1);
  const live = useRef(a);
  useEffect(() => {
    live.current = a;
  });

  // A send, a Send later or an Undo changes the outbox without the engine saying so.
  useEffect(() => {
    if (!enabled || !session) return;
    const off = session.subscribe(() => setBump((n) => n + 1));
    return () => {
      off();
    };
  }, [enabled, session]);

  useEffect(() => {
    if (!enabled || !port) return;
    let gone = false;
    void readOutbox(port, live.current.now()).then(
      (got) => !gone && setEntries(got),
      () => !gone && setEntries([]),
    );
    return () => {
      gone = true;
    };
  }, [enabled, port, refreshKey, bump]);

  // A scheduled send goes at its time: read again then.
  const wait = entries ? nextReadIn(entries, a.now()) : null;
  useEffect(() => {
    if (!enabled || wait === null) return;
    const t = setTimeout(() => setBump((n) => n + 1), wait);
    return () => clearTimeout(t);
  }, [enabled, wait, entries]);

  const nowMs = a.now();
  const offlineIds = new Set(a.accounts.filter((x) => x.syncState === "offline").map((x) => x.id));
  const offlineKey = [...offlineIds].join(",");
  const list = entries ?? [];
  const state = useMemo<V4OutboxState>(() => {
    if (!enabled || !entries) return EMPTY;
    const off = new Set(offlineKey ? offlineKey.split(",") : []);
    return {
      place: outboxPlace(entries),
      rows: entries.map((e) => outboxRow(e, nowMs)),
      extras: Object.fromEntries(
        entries.map((e) => [e.id, outboxExtras(e, nowMs, off.has(e.accountId))]),
      ),
      loaded: true,
      note: outboxNote(entries),
    };
    // `nowMs` moves every render; the words change only with the minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, entries, offlineKey, Math.floor(nowMs / 60_000)]);

  const actions = useOutboxActions(a, refresh, hide);
  const quit = useV4QuitGuard(enabled, list, nowMs, entries !== null);

  const render = (threadId: string | null, slot: V4ReaderSlot): ReactNode => {
    const entry = list.find((e) => e.id === threadId) ?? null;
    const account = entry ? a.accounts.find((x) => x.id === entry.accountId) : undefined;
    return (
      <V4OutboxReader
        entry={entry}
        slot={slot}
        nowMs={nowMs}
        provider={account?.provider ?? null}
        offline={account?.syncState === "offline"}
        canChangeTime={!!port?.scheduleSend}
        onSendNow={(e) => {
          moveOn(slot, e.id);
          void actions.sendNow(e);
        }}
        onChangeTime={(e, at) => void actions.changeTime(e, at)}
        onEdit={(e) => void actions.edit(e)}
        onDelete={(e) => {
          moveOn(slot, e.id);
          void actions.remove(e);
        }}
        onRemoveAttachment={(e, fileId) => void actions.removeAttachment(e, fileId)}
        onShareLink={
          port?.shareAttachmentLink ? (e, file) => void actions.shareLink(e, file) : undefined
        }
      />
    );
  };

  /** The right panel beside an Outbox email: its conversation's (a reply), else none. */
  const panelThread = (current: string | null, otherwise: string | null) =>
    isOutboxRowId(current)
      ? (list.find((e) => e.id === current)?.draft?.threadId ?? null)
      : otherwise;

  return {
    state,
    entries: list,
    render,
    panelThread,
    quit: quit.dialog,
    requestQuit: quit.request,
  };
}

/** The compose session's Send later confirmation, v4 only (a ref the session reads);
 *  `track` lets the undo key (⌘Z) take it back while the toast shows. */
export function useV4ScheduledToast(
  v4: boolean,
  now: () => number,
  track: (id: string | number, untilMs: number, undo: () => void) => void,
) {
  const ref = useRef<ComposeDeps["showScheduled"]>(undefined);
  ref.current = v4
    ? (handle, actions) => {
        const id = showV4ScheduledToast({ handle, now, onUndo: actions.undo });
        track(id, now() + UNDO_TOAST_MS, actions.undo);
      }
    : undefined;
  return ref;
}

/** After Send now the next email opens (or the list comes back in Full). */
function moveOn(slot: V4ReaderSlot, id: string) {
  const at = slot.ids.indexOf(id);
  const next = slot.ids[at + 1] ?? slot.ids[at - 1];
  if (next) slot.go(next);
  else slot.onBack();
}

function toName(e: V4OutboxEntry): string {
  const names = [...e.to, ...e.cc].map((p) => p.name || p.email);
  if (names.length <= 1) return names[0] ?? "them";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]} and ${names.length - 1} others`;
}

/** Send now, Retry now, Change time, Edit, Delete and a size failure's two ways out. */
function useOutboxActions(
  a: UseV4OutboxArgs,
  refresh: () => void,
  hide: (id: string, on: boolean) => void,
) {
  const port = a.port;

  /** A compose still holding this draft (a failed reply reopened under its conversation,
   *  or popped out) closes without saving, so it can't send or save it again (W3). */
  const release = async (draftId: string | null | undefined) => {
    if (!draftId) return;
    await Promise.all([a.session?.taken(draftId), a.popSession?.taken(draftId)]);
  };

  /** The draft back out of the outbox (or a failed one cleared), ready to queue again. */
  const takeBack = async (e: V4OutboxEntry): Promise<string | null> => {
    if (!port) return null;
    await release(e.draftId);
    if (e.outboxId) {
      const { draftId } = await port.undoSend(e.outboxId);
      await release(draftId);
      return draftId;
    }
    const d = e.draft;
    if (!d) return null;
    await port.saveDraft({
      draftId: d.id,
      accountId: d.accountId,
      threadId: d.threadId,
      doc: { ...d.doc, lastError: null, scheduledForMs: null },
    });
    return d.id;
  };

  /** Queues it with the undo window and the page's countdown toast, so its Undo and
   *  the undo key take it back; a scheduled email goes back to its time. */
  const queue = async (e: V4OutboxEntry, draftId: string) => {
    if (!port) return;
    const handle = await port.queueSend({ draftId, undoSeconds: a.undoSeconds() });
    refresh();
    const back = e.kind === "scheduled" ? e.atMs : null;
    const undo = () =>
      void (async () => {
        const { draftId: id } = await port.undoSend(handle.outboxId);
        if (id && back !== null && port.scheduleSend)
          await port.scheduleSend({ draftId: id, sendAtMs: back });
        // Back to a draft: "Remind me if no reply" waits for it to be sent again.
        else if (id) await dropReminder(id);
        refresh();
      })();
    const to = e.to.map((p) => (p.name ? `${p.name} <${p.email}>` : p.email)).join(", ");
    a.showSent(
      handle,
      { undo, edit: undo },
      {
        kind: "new",
        to,
        threadId: e.draft?.threadId ?? null,
        markedDone: false,
        followUpMs: null,
        // Offline, the toast says it waits in the Outbox (W16).
        accountId: e.accountId,
      },
    );
  };

  /**
   * Taken back but not queued again (W11): it goes back as it was (a scheduled email to
   * its time, a failed one with its reason), else it opens as the draft it now is. The
   * toast says which.
   */
  const putBack = async (e: V4OutboxEntry, draftId: string, what: string) => {
    if (!port) return;
    try {
      if (e.kind === "scheduled" && e.atMs !== null && port.scheduleSend) {
        await port.scheduleSend({ draftId, sendAtMs: e.atMs });
        toast.error(`${what} It's still in the Outbox.`);
        return;
      }
      if (!e.outboxId && e.draft) {
        await port.saveDraft({
          draftId,
          accountId: e.draft.accountId,
          threadId: e.draft.threadId,
          doc: e.draft.doc,
        });
        // Back in the Outbox only if the engine kept its reason; else it's a draft now.
        const back = await port.getDraft(draftId);
        if (back?.doc.lastError) {
          toast.error(`${what} It's still in the Outbox.`);
          return;
        }
      }
    } catch {
      // Falls through: it's a draft now, and opens as one.
    }
    const draft = await port.getDraft(draftId).catch(() => null);
    toast.error(`${what} It's in Drafts.`);
    if (draft) a.openDraft(draft);
  };

  const sendNow = async (e: V4OutboxEntry) => {
    if (!port) return;
    if (e.kind === "unconfirmed" && e.outboxId) return settleUnconfirmed(e.outboxId, "resend");
    let draftId: string | null = null;
    try {
      draftId = await takeBack(e);
      if (draftId) await queue(e, draftId);
      else toast("It's already on its way.");
    } catch (err) {
      if (draftId) await putBack(e, draftId, "Couldn't send it.");
      else toast.error(errText(err, "Couldn't send it. It's still in the Outbox."));
    }
    refresh();
  };

  const changeTime = async (e: V4OutboxEntry, atMs: number) => {
    if (!port?.scheduleSend) return;
    let draftId: string | null = null;
    try {
      draftId = await takeBack(e);
      if (draftId) await port.scheduleSend({ draftId, sendAtMs: atMs });
      else toast("It's already on its way.");
    } catch (err) {
      if (draftId) await putBack(e, draftId, "Couldn't change the time.");
      else toast.error(errText(err, "Couldn't change the time."));
    }
    refresh();
  };

  const edit = async (e: V4OutboxEntry) => {
    if (!port) return;
    const draftId = e.outboxId ? await takeBack(e) : e.draftId;
    // Back to a draft: "Remind me if no reply" waits for it to be sent again.
    await dropReminder(draftId);
    await release(draftId);
    const draft = draftId ? await port.getDraft(draftId) : null;
    refresh();
    if (draft) a.openDraft(draft);
    else toast("It's already on its way.");
  };

  /** A size failure: send it without the file, or with a link in its place. */
  const resendWith = async (
    e: V4OutboxEntry,
    change: (doc: MailDraftRow["doc"]) => MailDraftRow["doc"],
  ) => {
    const d = e.draft;
    if (!port || !d) return;
    try {
      await release(d.id);
      await port.saveDraft({
        draftId: d.id,
        accountId: d.accountId,
        threadId: d.threadId,
        doc: change({ ...d.doc, lastError: null, scheduledForMs: null }),
      });
      await queue(e, d.id);
    } catch (err) {
      toast.error(errText(err, "Couldn't send it. It's still in the Outbox."));
    }
  };
  const removeAttachment = (e: V4OutboxEntry, fileId: string) =>
    resendWith(e, (doc) => ({
      ...doc,
      attachments: doc.attachments.filter((f) => f.id !== fileId),
    }));
  const shareLink = async (e: V4OutboxEntry, file: { id: string; filename: string }) => {
    if (!port?.shareAttachmentLink || !e.draft) return;
    try {
      const { url } = await port.shareAttachmentLink({
        accountId: e.accountId,
        id: file.id,
        filename: file.filename,
      });
      // Escaped, and only a web link: otherwise nothing changes (outbox-model.ts).
      const next = sharedLinkDoc(e.draft.doc, file, url);
      if (!next) {
        toast.error("Couldn't share the file.");
        return;
      }
      await resendWith(e, (doc) => ({
        ...next,
        lastError: doc.lastError,
        scheduledForMs: doc.scheduledForMs,
      }));
    } catch (err) {
      toast.error(errText(err, "Couldn't share the file."));
    }
  };

  // An unconfirmed send is never resent on its own: Send again and Delete ask the engine.
  const settleUnconfirmed = async (outboxId: string, how: "resend" | "discard") => {
    if (!port) return;
    try {
      if (how === "resend") {
        if (await port.resendUnconfirmed(outboxId)) toast("Sending again");
      } else await port.discardUnconfirmed(outboxId);
    } catch (err) {
      toast.error(
        errText(err, how === "resend" ? "Couldn't send it again." : "Couldn't delete it."),
      );
    }
    refresh();
  };
  const deleteQueued = outboxDelete(a, refresh, hide, release);
  const remove = (e: V4OutboxEntry) =>
    e.kind === "unconfirmed" && e.outboxId
      ? settleUnconfirmed(e.outboxId, "discard")
      : deleteQueued(e);

  return { sendNow, changeTime, edit, remove, removeAttachment, shareLink };
}

const DELETED = "Email deleted";

/** Taken back to a draft: the reminder its send set ("Remind me if no reply") is undone. */
async function dropReminder(draftId: string | null | undefined) {
  await takeSentReminder(draftId)
    ?.undo()
    .catch(() => undefined);
}

/** Delete's toast: Undo or the undo key (⌘Z) take it back, once; `commit` runs when it
 *  closes without either. */
function deletedToast(a: UseV4OutboxArgs, undo: () => void, commit?: () => void) {
  let undone = false;
  const once = () => {
    if (undone) return;
    undone = true;
    undo();
  };
  const id = undoToast(DELETED, {
    onUndo: once,
    // ⌘Z dismisses the toast before undoing: a commit then must not delete it.
    ...(commit ? { onCommit: () => !undone && commit() } : {}),
    undoKey: keyText("⌘Z", isMacPlatform()),
    className: KEYED_TOAST,
  });
  a.track?.(id, a.now() + UNDO_TOAST_MS, once);
}

/**
 * Delete (call 92): it leaves the Outbox at once, with Undo like every delete. A queued
 * one comes out of the queue now, so it can't send while Undo shows, and its draft goes
 * with it; Undo puts it back as it was (a scheduled one at its time). A failed one waits
 * on you anyway: it hides until the toast goes, then its draft is deleted, unless you
 * opened it meanwhile.
 */
function outboxDelete(
  a: UseV4OutboxArgs,
  refresh: () => void,
  hide: (id: string, on: boolean) => void,
  release: (draftId: string | null | undefined) => Promise<void>,
) {
  const port = a.port;
  const opened = (draftId: string) =>
    a.session?.active?.draftId === draftId || a.popSession?.active?.draftId === draftId;

  const putBack = async (e: V4OutboxEntry, d: MailDraftRow, reminder: SentReminder | null) => {
    if (!port) return;
    try {
      const { draftId } = await port.saveDraft({
        accountId: d.accountId,
        threadId: d.threadId,
        doc: d.doc,
      });
      if (e.kind === "scheduled" && e.atMs !== null && port.scheduleSend)
        await port.scheduleSend({ draftId, sendAtMs: e.atMs });
      else await port.queueSend({ draftId, undoSeconds: a.undoSeconds() });
      // Its "Remind me if no reply" comes back with it.
      if (reminder) {
        await reminder.redo().catch(() => undefined);
        rememberSentReminder(draftId, reminder);
      }
    } catch (err) {
      toast.error(errText(err, "Couldn't put it back."));
    }
    refresh();
  };

  /** Still the failed send it was: not retried, reopened or queued while Undo showed. */
  const stillFailed = async (draftId: string) => {
    if (!port || opened(draftId)) return false;
    const now = await port.getDraft(draftId).catch(() => null);
    return !!now?.doc.lastError && !now.queued;
  };

  const failed = (e: V4OutboxEntry, draftId: string) => {
    hide(e.id, true);
    deletedToast(
      a,
      () => hide(e.id, false),
      () =>
        void (async () => {
          if (port && (await stillFailed(draftId))) {
            await port.discardDraft(draftId).catch(() => undefined);
            // Gone for good: so is the reminder its send set.
            await dropReminder(draftId);
          }
          hide(e.id, false);
          refresh();
        })(),
    );
  };

  return async (e: V4OutboxEntry) => {
    if (!port) return;
    try {
      await release(e.draftId);
      if (!e.outboxId) return e.draftId ? failed(e, e.draftId) : undefined;
      const { draftId } = await port.undoSend(e.outboxId);
      if (!draftId) {
        toast("It's already on its way.");
        refresh();
        return;
      }
      await release(draftId);
      // A reminder set with it ("Remind me if no reply") goes too; Undo sets it again.
      const reminder = takeSentReminder(draftId);
      await reminder?.undo().catch(() => undefined);
      // Read fresh for Undo's copy: the Outbox's own read may not have had it.
      const d = (await port.getDraft(draftId)) ?? e.draft;
      await port.discardDraft(draftId);
      refresh();
      deletedToast(
        a,
        d ? () => void putBack(e, d, reminder) : () => toast.error("Couldn't put it back."),
      );
    } catch (err) {
      toast.error(errText(err, "Couldn't delete it."));
      refresh();
    }
  };
}

/** Send later's confirmation: "Sends Mon 1 Dec, 9:00" with Undo, which reopens the draft. */
export function showV4ScheduledToast(o: {
  handle: MailSendHandle;
  now: () => number;
  onUndo: () => void;
}): string | number {
  const mac = isMacPlatform();
  return undoToast(sendsText(o.handle.sendAtMs, o.now()), {
    onUndo: o.onUndo,
    undoKey: keyText("⌘Z", mac),
    className: KEYED_TOAST,
  });
}

/**
 * The quit question (AC38, 55 a): with an email due in the next 24 hours, quitting
 * asks once; Keep open is the default. `request()` answers true when quitting can go
 * ahead now. Nothing on the web or in today's desktop app asks it yet (the close hook
 * is Rust's, Engine lane); the `quit` fixture scenario asks on load for review.
 */
export function useV4QuitGuard(
  enabled: boolean,
  entries: readonly V4OutboxEntry[],
  nowMs: number,
  loaded: boolean,
) {
  const [open, setOpen] = useState(false);
  const due = quitDue(entries, nowMs);
  const request = (): boolean => {
    if (!enabled || due.length === 0) return true;
    setOpen(true);
    return false;
  };
  // Windows: closing the last window counts as quitting (§6, AC67). The window's close
  // asks here first; with nothing due it closes, else Quit closes it for good.
  const byWindow = useRef(false);
  const dueNow = due.length > 0;
  useEffect(() => {
    if (!enabled || !dueNow) return;
    const ask = (e: Event) => {
      e.preventDefault();
      byWindow.current = true;
      setOpen(true);
    };
    window.addEventListener(WINDOW_CLOSE_REQUEST, ask);
    return () => window.removeEventListener(WINDOW_CLOSE_REQUEST, ask);
  }, [enabled, dueNow]);
  const close = (quit: boolean) => {
    setOpen(false);
    if (quit && byWindow.current) void quitWindow();
    byWindow.current = false;
  };
  // The in-page stand-in: `quit` opens the question once the Outbox has loaded.
  const asked = useRef(false);
  useEffect(() => {
    if (!enabled || !loaded || asked.current) return;
    if (mailEngineMode() !== "fixture" || !mailFixtureScenario().includes("quit")) return;
    asked.current = true;
    if (quitDue(entries, nowMs).length > 0) setOpen(true);
  });
  const dialog = (
    <V4QuitDialog
      open={enabled && open && due.length > 0}
      due={due}
      nowMs={nowMs}
      // Quit after the window's close closes it; ⌘Q's hands back to Rust's close hook
      // (Engine lane), so here it only closes the question.
      onQuit={() => close(true)}
      onKeepOpen={() => close(false)}
    />
  );
  return { request, dialog };
}

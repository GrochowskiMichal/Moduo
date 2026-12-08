// A conversation's Send later and scheduled messages (CF-8, call 14), as the
// chat screen wires them: the composer's `onSendLater`, and the grey rows the
// stream draws in its `tail` slot (`ScheduledTail`). Split out of
// chat-screen.tsx (size ratchet).

import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import type { ModuoRuntime } from "@/lib/runtime.types";

import { ChatComposer, type ChatComposerHandle } from "../composer/chat-composer";
import { parseStored, toBodyText } from "../markup-v2";
import type { ChatMessage, ChatPerson, ChatScheduledMessage } from "../model";
import type { ChatStore, ChatWriteResult } from "../store/store";
import type { BodyContext } from "../stream/message-body";
import type { MessageStreamHandle } from "../stream/message-stream";
import { ScheduledRows } from "./scheduled-rows";
import { type ScheduledStore, useScheduled } from "./scheduled-store";

function failed(res: ChatWriteResult, fallback: string): boolean {
  if (res.ok) return false;
  toast(res.offline ? "Offline" : res.message || fallback);
  return true;
}

export type ScheduledHere = {
  scheduled: ScheduledStore | null;
  /** Yours here, not yet in the stream (one that went is drawn as a message). */
  rows: readonly ChatScheduledMessage[];
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  /** The composer's Send later: true once the server took it. */
  sendLater: ((body: string, at: string) => Promise<boolean>) | undefined;
  sendNow: (row: ChatScheduledMessage) => void;
  edit: (row: ChatScheduledMessage) => void;
  cancel: (row: ChatScheduledMessage) => void;
};

export function useScheduledHere(args: {
  store: ChatStore | null;
  conversationId: string | null;
  streamRows: readonly ChatMessage[] | undefined;
  replyingTo: ChatMessage | null;
  setReplyingTo: (m: ChatMessage | null) => void;
  composerRef: RefObject<ChatComposerHandle | null>;
  streamRef: RefObject<MessageStreamHandle | null>;
}): ScheduledHere {
  const { store, conversationId, streamRows, replyingTo, setReplyingTo, composerRef, streamRef } =
    args;
  const { scheduled, rows: all } = useScheduled(store, conversationId);
  const [editingId, setEditingId] = useState<string | null>(null);
  // A switch of conversation is the trigger.
  useEffect(() => setEditingId(null), [conversationId]);

  const rows = useMemo(() => {
    if (all.length === 0) return all;
    const sent = new Set((streamRows ?? []).map((r) => r.id));
    return all.filter((s) => !sent.has(s.id));
  }, [all, streamRows]);

  const sendLater = useCallback(
    async (body: string, at: string): Promise<boolean> => {
      if (!scheduled || !conversationId) return false;
      const res = await scheduled.schedule({
        channelId: conversationId,
        body,
        sendAt: at,
        replyToId: replyingTo?.id ?? null,
      });
      if (!res.ok) {
        toast(res.offline ? "You're offline. Send later needs a connection." : res.message);
        return false;
      }
      setReplyingTo(null);
      streamRef.current?.showLatest();
      return true;
    },
    [scheduled, conversationId, replyingTo, setReplyingTo, streamRef],
  );

  const sendNow = useCallback(
    (row: ChatScheduledMessage) => {
      void scheduled?.sendNow(row).then((res) => {
        if (!failed(res, "Couldn't send it.")) streamRef.current?.showLatest();
      });
    },
    [scheduled, streamRef],
  );

  const edit = useCallback(
    (row: ChatScheduledMessage) => {
      if (!row.failedAt) {
        setEditingId(row.id);
        return;
      }
      // One that couldn't go comes back to the composer as a draft.
      if ((store?.draft(row.channelId) ?? "").trim()) {
        toast("Send or clear what you're writing first.");
        return;
      }
      // No composer here (archived, a viewer, announcements only): the row
      // stays, and its words go to the clipboard instead.
      if (!composerRef.current?.restore(row.body)) {
        void navigator.clipboard
          ?.writeText(toBodyText(parseStored(row.body)))
          .then(() => toast("You can't write here now. The text is copied."))
          .catch(() => toast("You can't write here now. The message stays here."));
        return;
      }
      void scheduled?.cancel(row).then((res) => failed(res, "Couldn't move it."));
    },
    [scheduled, store, composerRef],
  );

  const cancel = useCallback(
    (row: ChatScheduledMessage) => {
      void scheduled?.cancel(row).then((res) => {
        if (failed(res, "Couldn't cancel it.")) return;
        if ("gone" in res && res.gone) toast("It was already sent.");
      });
    },
    [scheduled],
  );

  return {
    scheduled,
    rows,
    editingId,
    setEditingId,
    sendLater: scheduled ? sendLater : undefined,
    sendNow,
    edit,
    cancel,
  };
}

/**
 * The conversation's Send later (for its composer) and its grey rows (for the
 * stream's `tail`, absent when there are none).
 */
export function useScheduledTail(
  args: Parameters<typeof useScheduledHere>[0] & Omit<TailProps, "here">,
): { sendLater: ScheduledHere["sendLater"]; tail: ReactNode } {
  const here = useScheduledHere(args);
  const { runtime, workspaceId, selfId, people, ctx, onDone } = args;
  return {
    sendLater: here.sendLater,
    tail:
      here.rows.length > 0 ? (
        <ScheduledTail
          here={here}
          runtime={runtime}
          workspaceId={workspaceId}
          selfId={selfId}
          people={people}
          ctx={ctx}
          onDone={onDone}
        />
      ) : undefined,
  };
}

type TailProps = {
  here: ScheduledHere;
  runtime: ModuoRuntime | null;
  workspaceId: string | null;
  selfId: string;
  people: readonly ChatPerson[];
  ctx: BodyContext;
  /** Back to the conversation's composer after an edit. */
  onDone: () => void;
};

/**
 * An in-place edit of a scheduled message (CF-8 review): the editor stays open
 * with your words until the server confirms; a refusal says why and keeps
 * them. Answers `false`, so the composer never clears on its own.
 */
export function saveScheduledEdit(
  here: Pick<ScheduledHere, "scheduled" | "setEditingId">,
  row: ChatScheduledMessage,
  body: string,
  onDone: () => void,
): false {
  void here.scheduled?.edit(row, body).then((res) => {
    if (failed(res, "Couldn't save it.")) return;
    here.setEditingId(null);
    onDone();
  });
  return false;
}

/** The grey rows at the end of the stream, editing in place with the chat composer. */
export function ScheduledTail({
  here,
  runtime,
  workspaceId,
  selfId,
  people,
  ctx,
  onDone,
}: TailProps) {
  const self = ctx.personOf(selfId);
  return (
    <ScheduledRows
      rows={here.rows}
      self={self}
      selfName={self?.name ?? "You"}
      ctx={ctx}
      editingId={here.editingId}
      renderEditor={(row) => (
        <ChatComposer
          mode="edit"
          className="mt-0.5"
          runtime={runtime}
          workspaceId={workspaceId}
          selfId={selfId}
          people={people}
          placeholder="Edit scheduled message"
          initial={row.body}
          autoFocus
          onCancel={() => {
            here.setEditingId(null);
            onDone();
          }}
          onSend={(body) => saveScheduledEdit(here, row, body, onDone)}
        />
      )}
      onSendNow={here.sendNow}
      onEdit={here.edit}
      onCancel={here.cancel}
    />
  );
}

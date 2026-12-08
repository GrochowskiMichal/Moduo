// A message's verbs for the hover toolbar and the ⋯ menu (split out of
// `message-stream.tsx`): the stream and the chain panel (call 7: "the full ⋯
// menu") build them the same way, from the same handlers.

import { canonicalReactionKey } from "@contracts/vocabularies";
import { toast } from "sonner";

import { dispatchOpenSettings } from "../../settings/settings-events";
import type { ChatMessage } from "../model";
import { copyMessageText } from "./forward";
import type { MessageVerbs } from "./message-actions";

/** The handlers a message's verbs call (the stream's props; the chain panel passes the same). */
export type VerbHandlers = {
  onReact: (m: ChatMessage, key: string, on: boolean) => void;
  onReply: (m: ChatMessage) => void;
  onTask: (m: ChatMessage) => void;
  /** Edit in place (absent: no Edit, the chain panel). */
  onStartEdit?: (m: ChatMessage) => void;
  onDelete: (m: ChatMessage) => void;
  onPin: (m: ChatMessage) => void;
  onCopyLink: (m: ChatMessage) => void;
  onMarkUnread: (m: ChatMessage) => void;
  onDecision?: (m: ChatMessage) => void;
  onRemind?: (m: ChatMessage) => void;
  onReplyPrivately?: (m: ChatMessage) => void;
  /** "Forward to…" (call 10): absent, no item. */
  onForward?: (m: ChatMessage) => void;
  replyToFor?: (m: ChatMessage) => (() => void) | undefined;
  wrapUpFor?: (m: ChatMessage) => (() => void) | undefined;
  onMoveMany?: (ms: ChatMessage[]) => void;
  canMoveOthers?: boolean;
};

/** Edit and Delete (your own, where you may post) and Mark as decision (a sent one). */
function writeVerbs(m: ChatMessage, p: VerbHandlers, decide: boolean, mine: boolean) {
  return {
    onEdit: mine && p.onStartEdit ? () => p.onStartEdit?.(m) : undefined,
    onDelete: mine ? () => p.onDelete(m) : undefined,
    onDecision: p.onDecision && decide ? () => p.onDecision?.(m) : undefined,
  };
}

export function messageVerbs(
  m: ChatMessage,
  p: VerbHandlers,
  ctx: {
    selfId: string | null;
    canWrite: boolean;
    onAnyEmoji?: () => void;
    /** Link previews (call 13): Remove preview, for the sender (absent: no item). */
    onRemovePreview?: () => void;
    /** Make a note (CF-11): absent, no item. */
    onNote?: () => void;
  },
): MessageVerbs {
  const { selfId, canWrite } = ctx;
  const own = !!selfId && m.authorId === selfId && m.authorKind === "user";
  const sent = !m.sendState;
  return {
    ...writeVerbs(m, p, canWrite && sent, canWrite && own),
    onReact: (picked) => {
      const key = canonicalReactionKey(picked);
      const mine = !!selfId && (m.reactions[key] ?? []).includes(selfId);
      p.onReact(m, key, !mine);
    },
    onReply: () => p.onReply(m),
    onReplyTo: p.replyToFor?.(m),
    onWrapUp: p.wrapUpFor?.(m),
    onMoveTo:
      p.onMoveMany && canWrite && sent && (own || p.canMoveOthers)
        ? () => p.onMoveMany?.([m])
        : undefined,
    onReplyPrivately:
      p.onReplyPrivately && m.authorId && m.authorKind === "user" && !own
        ? () => p.onReplyPrivately?.(m)
        : undefined,
    onTask: () => p.onTask(m),
    onRemind: p.onRemind && sent ? () => p.onRemind?.(m) : undefined,
    onPin: canWrite ? () => p.onPin(m) : undefined,
    onCopyLink: () => p.onCopyLink(m),
    // A message of files only has no words to copy.
    onCopyText: m.body.trim()
      ? () =>
          void copyMessageText(m).then((ok) =>
            toast(ok ? "Text copied" : "Couldn't copy the text."),
          )
      : undefined,
    onForward: p.onForward && sent && !m.deletedAt ? () => p.onForward?.(m) : undefined,
    onMarkUnread: () => p.onMarkUnread(m),
    onCustomize: () => dispatchOpenSettings({ section: "chat" }),
    onAnyEmoji: ctx.onAnyEmoji,
    onRemovePreview: ctx.onRemovePreview,
    onNote: ctx.onNote,
  };
}

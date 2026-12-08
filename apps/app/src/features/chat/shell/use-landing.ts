// Landing on a message the link names (split out of `chat-screen.tsx`): drawn
// already, the stream brings it into view and lights it; else the window loads
// around it. Keyed on each jump, so the same message twice lands twice.

import { type RefObject, useCallback, useEffect, useReducer, useRef } from "react";
import { toast } from "sonner";

import type { ChatStore, ChatWindow } from "../store/store";
import type { MessageStreamHandle } from "../stream/message-stream";

/** A jump asked for, until the link names it (the router updates the link in a transition). */
export type PendingJump = { id: string; from: string | null; at: number };

/**
 * How long a landing waits for a jump's link. A jump whose link never comes
 * (the navigation was dropped or replaced) stops holding later landings then.
 */
export const JUMP_WAIT_MS = 2_000;

/**
 * What a landing does with the jump waiting for its link: `wait` while the
 * link still names the message the jump started from (the new one is on its
 * way), else `clear` it and land. A jump older than `JUMP_WAIT_MS` never holds.
 */
export function pendingJumpStep(
  pending: PendingJump | null,
  messageId: string,
  now: number,
): "none" | "wait" | "clear" | "dropped" {
  if (!pending) return "none";
  if (pending.id !== messageId && pending.from === messageId) {
    // Never landed: the link still names where the jump started, which already landed.
    return now - pending.at < JUMP_WAIT_MS ? "wait" : "dropped";
  }
  return "clear";
}

type LandingInput = {
  store: ChatStore | null;
  ready: boolean;
  conversationId: string | null;
  messageId: string | null;
  chainId: string | null;
  streamWin: ChatWindow | undefined;
  streamRef: RefObject<MessageStreamHandle | null>;
};

/**
 * The landing, and `bumpJump` for each "go to this message" from inside Chat
 * (the same message again, the link unchanged, still lands and lights up).
 * `openChainLater` is set by the screen once its `openChain` exists.
 */
export function useMessageLanding({
  store,
  ready,
  conversationId,
  messageId,
  chainId,
  streamWin,
  streamRef,
}: LandingInput) {
  const [jumpNonce, bumpNonce] = useReducer((n: number) => n + 1, 0);
  const pendingJump = useRef<PendingJump | null>(null);
  const linkMessage = useRef(messageId);
  linkMessage.current = messageId;
  const linkConversation = useRef(conversationId);
  linkConversation.current = conversationId;
  const openChainLater = useRef<((rootId: string, replyId?: string) => void) | null>(null);
  const bumpJump = useCallback((id: string) => {
    pendingJump.current = { id, from: linkMessage.current, at: Date.now() };
    bumpNonce();
  }, []);

  const landed = useRef<string | null>(null);
  useEffect(() => {
    if (!store || !ready || !conversationId || !messageId || !streamWin?.loaded) return;
    const step = pendingJumpStep(pendingJump.current, messageId, Date.now());
    if (step === "wait") return;
    if (step !== "none") pendingJump.current = null;
    const key = `${conversationId}|${messageId}|${jumpNonce}`;
    // A dropped jump doesn't land the old link again (it would scroll you back there).
    if (step === "dropped") landed.current = key;
    if (landed.current === key) return;
    landed.current = key;
    const load = () =>
      void store.openAt(conversationId, messageId).then((at) => {
        if (!at) toast("That message isn't available.");
      });
    const held = streamWin.rows.find((m) => m.id === messageId);
    if (!held) {
      load();
      return;
    }
    // After the stream has laid out (and made its own first move to the end).
    requestAnimationFrame(() => {
      // Moved on before the frame (another conversation or message): not ours.
      if (linkConversation.current !== conversationId || linkMessage.current !== messageId) return;
      if (streamRef.current?.jumpTo(messageId)) return;
      // Held but not drawn: a wrapped chain's reply opens in its chain (the
      // link's `t` does that already); the row past the window's edge loads
      // the window around it.
      if (held.parentId) {
        if (!chainId) openChainLater.current?.(held.parentId, messageId);
      } else load();
    });
  }, [store, ready, conversationId, messageId, streamWin, jumpNonce, chainId, streamRef]);

  return { bumpJump, openChainLater };
}

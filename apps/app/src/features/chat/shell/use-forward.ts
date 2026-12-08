// "Forward to…" (chat final, call 10) for the conversation screen: the
// message being forwarded, the dialog's step, and the forward itself. The
// audience is asked first; when people in the target couldn't read the
// source, the dialog shows Move's warning before anything is sent.

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { ChatChannel, ChatMessage, ChatPerson } from "../model";
import type { ChatStore } from "../store/store";
import { forwardBody, visibleText } from "../stream/forward";
import type { ForwardStep } from "../stream/forward-dialog";
import { authorName } from "../stream/rows";

export function useForward({
  store,
  conversationId,
  personOf,
  paused = false,
}: {
  store: ChatStore | null;
  conversationId: string | null;
  personOf: (id: string) => ChatPerson | undefined;
  /** The plan doesn't include chat: nothing can be forwarded (no item). */
  paused?: boolean;
}) {
  const [message, setMessage] = useState<ChatMessage | null>(null);
  const [step, setStep] = useState<ForwardStep>({ step: "pick" });
  const [busy, setBusy] = useState(false);
  // The message the dialog is for now: an answer for one closed meanwhile sends nothing.
  const current = useRef<ChatMessage | null>(null);
  current.current = message;
  // Another conversation: the dialog closes.
  useEffect(() => setMessage(null), [conversationId]);

  const ask = useCallback((m: ChatMessage) => {
    setStep({ step: "pick" });
    setMessage(m);
  }, []);

  const send = useCallback(
    (m: ChatMessage, target: ChatChannel, title: string) => {
      if (!store) return;
      const person = m.authorId ? personOf(m.authorId) : undefined;
      store.send({
        channelId: target.id,
        body: forwardBody({
          messageId: m.id,
          author: authorName(m, person),
          at: m.createdAt,
          text: visibleText(m),
        }),
      });
      setMessage(null);
      toast(`Forwarded to ${title}`);
    },
    [store, personOf],
  );

  const pick = useCallback(
    async (target: ChatChannel, title: string) => {
      const m = message;
      if (!store || !m || busy) return;
      setBusy(true);
      const res = await store.forwardAudience(m.id, target.id);
      setBusy(false);
      if (current.current !== m) return;
      if (!res.ok) {
        toast(res.offline ? "Offline" : res.message || "Couldn't forward it.");
        return;
      }
      if (res.newly > 0) setStep({ step: "confirm", target, targetTitle: title, newly: res.newly });
      else send(m, target, title);
    },
    [store, message, busy, send],
  );

  const confirm = useCallback(() => {
    if (message && step.step === "confirm") send(message, step.target, step.targetTitle);
  }, [message, step, send]);

  return {
    open: !!message,
    close: () => {
      current.current = null;
      setMessage(null);
    },
    ask: paused ? undefined : ask,
    step,
    busy,
    pick: (target: ChatChannel, title: string) => void pick(target, title),
    confirm,
  };
}

// Send again from a Sent row (MV4-9, #sent): the row asks, the page's v4 composer answers
// with the same action as the reader's ⋯ menu (`useV4PageComposer().sendAgain`, MV4-4):
// a copy of the email you sent opens as a new draft.

import { useEffect, useRef } from "react";

let handler: ((threadId: string) => void) | null = null;

/** The row's Send again; nothing while no page composer listens. */
export function requestSendAgain(threadId: string): void {
  handler?.(threadId);
}

/** The page's composer answers Send again while v4 is on. */
export function useSendAgainHandler(enabled: boolean, run: (threadId: string) => void): void {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (!enabled) return;
    const mine = (id: string) => latest.current(id);
    handler = mine;
    return () => {
      if (handler === mine) handler = null;
    };
  }, [enabled]);
}

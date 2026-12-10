// How long the Tasks store's changes have waited to send (the Offline capsule).
// Online, every capture and check-off waits a moment in the outbox on its way
// out: the bar says "2 waiting to sync" only once something has waited
// `PENDING_QUIET_MS`, so it doesn't flash after every change. The clock starts
// when the first change starts waiting (offline too) and resets once all is
// sent, so changes kept offline say so as soon as the network is back.

import { useEffect, useState } from "react";

import { PENDING_QUIET_MS } from "./live-words";

/** True once `pending` has stayed above zero for `quietMs`. */
export function useWaitedLong(pending: number, quietMs = PENDING_QUIET_MS): boolean {
  const waiting = pending > 0;
  const [waitedLong, setWaitedLong] = useState(false);
  // All sent: the next change starts a fresh wait (set during render, so it
  // never shows for a frame with the old answer).
  if (!waiting && waitedLong) setWaitedLong(false);

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaitedLong(true), quietMs);
    return () => clearTimeout(timer);
  }, [waiting, quietMs]);

  return waiting && waitedLong;
}

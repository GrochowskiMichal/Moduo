// Reload holds (SF-5, specs/ship-fast.md AC12): a downloaded UI bundle never applies while
// something would be lost by a reload. Each reason is set while its moment lasts and cleared
// after; `use-bundle-updater.ts` applies only when none is set. `setBundleHold` is a set of
// reasons (setting one twice and clearing it once clears it), for a single owner of a reason.
// Where several holders share a reason (four chat composers, three OAuth starts), each takes its
// own token with `acquireBundleHold`, so one holder finishing never clears another's hold.

import { useEffect } from "react";

export type BundleHoldReason = "compose" | "chat-draft" | "oauth" | "native-update";

const holds = new Set<BundleHoldReason>();
// Token holders per reason.
const counts = new Map<BundleHoldReason, number>();
// Replaced on every change and stable in between, so it is a safe useSyncExternalStore snapshot.
let snapshot: BundleHoldReason[] = [];
const listeners = new Set<() => void>();

/** Set or clear one reason. Listeners hear only real changes. */
export function setBundleHold(reason: BundleHoldReason, on: boolean): void {
  if (holds.has(reason) === on) return;
  if (on) holds.add(reason);
  else holds.delete(reason);
  publish();
}

/** Hold `reason` until the returned release runs (once; later calls do nothing). */
export function acquireBundleHold(reason: BundleHoldReason): () => void {
  counts.set(reason, (counts.get(reason) ?? 0) + 1);
  publish();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (counts.get(reason) ?? 1) - 1;
    if (left > 0) counts.set(reason, left);
    else counts.delete(reason);
    publish();
  };
}

/** Recompute the snapshot; listeners hear only real changes. */
function publish(): void {
  const next = [...new Set([...holds, ...counts.keys()])];
  if (next.length === snapshot.length && next.every((r) => snapshot.includes(r))) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

/** The reasons set now (the same array until one changes). */
export function activeBundleHolds(): BundleHoldReason[] {
  return snapshot;
}

export function subscribeBundleHolds(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetBundleHoldsForTests(): void {
  holds.clear();
  counts.clear();
  snapshot = [];
  listeners.clear();
}

/** Hold `reason` while `work` runs (an OAuth sign-in waiting on the browser). */
export async function withBundleHold<T>(
  reason: BundleHoldReason,
  work: () => Promise<T>,
): Promise<T> {
  const release = acquireBundleHold(reason);
  try {
    return await work();
  } finally {
    release();
  }
}

/** Hold `reason` while `on` is true and the component is mounted. */
export function useBundleHold(reason: BundleHoldReason, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    return acquireBundleHold(reason);
  }, [reason, on]);
}

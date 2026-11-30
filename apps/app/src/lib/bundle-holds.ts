// Reload holds (SF-5, specs/ship-fast.md AC12): a downloaded UI bundle never applies while
// something would be lost by a reload. Each reason is set while its moment lasts and cleared
// after; `use-bundle-updater.ts` applies only when none is set. Holds are a set of reasons, not
// a count: setting one twice and clearing it once clears it.

import { useEffect } from "react";

export type BundleHoldReason = "compose" | "chat-draft" | "oauth" | "native-update";

const holds = new Set<BundleHoldReason>();
// Replaced on every change and stable in between, so it is a safe useSyncExternalStore snapshot.
let snapshot: BundleHoldReason[] = [];
const listeners = new Set<() => void>();

/** Set or clear one reason. Listeners hear only real changes. */
export function setBundleHold(reason: BundleHoldReason, on: boolean): void {
  if (holds.has(reason) === on) return;
  if (on) holds.add(reason);
  else holds.delete(reason);
  snapshot = [...holds];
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
  snapshot = [];
  listeners.clear();
}

/** Hold `reason` while `work` runs (an OAuth sign-in waiting on the browser). */
export async function withBundleHold<T>(
  reason: BundleHoldReason,
  work: () => Promise<T>,
): Promise<T> {
  setBundleHold(reason, true);
  try {
    return await work();
  } finally {
    setBundleHold(reason, false);
  }
}

/** Hold `reason` while `on` is true and the component is mounted. */
export function useBundleHold(reason: BundleHoldReason, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    setBundleHold(reason, true);
    return () => setBundleHold(reason, false);
  }, [reason, on]);
}

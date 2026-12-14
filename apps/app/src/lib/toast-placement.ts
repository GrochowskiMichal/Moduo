// How many toasts show at once while a page asks (specs/mail-v4.md §11, B5): every
// module's toasts sit above the bottom bar's centre (LC-4), and Mail v4 shows one at a
// time there. The page that sets a placement clears it on leaving.

import { useEffect, useSyncExternalStore } from "react";

export type ToastPlacement = {
  /** Who set it: only its owner clears it. */
  id: string;
  /** How many show at once (Mail: one). */
  visible?: number;
};

let current: ToastPlacement | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The placement asked for now, or null (the app's default). */
export function useToastPlacement(): ToastPlacement | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/** Holds `placement` while the caller is mounted; pass a stable object. */
export function useToastPlacementOwner(placement: ToastPlacement | null): void {
  useEffect(() => {
    if (!placement) return;
    current = placement;
    for (const l of listeners) l();
    return () => {
      if (current?.id !== placement.id) return;
      current = null;
      for (const l of listeners) l();
    };
  }, [placement]);
}

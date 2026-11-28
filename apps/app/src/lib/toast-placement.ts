// Where toasts show while a page asks (specs/mail-v4.md §11, B5): Mail v4 puts them
// one at a time above the bottom bar's centre, clear of the panel toggles; every other
// page keeps the app's corner. The page that sets a placement clears it on leaving.

import { useEffect, useSyncExternalStore } from "react";

export type ToastPlacement = {
  /** Who set it: only its owner clears it. */
  id: string;
  position: "bottom-center" | "bottom-right";
  /** The Toaster's bottom offset, as CSS ("calc(var(--bar-h) + var(--panel-gap))"). */
  bottom?: string;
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

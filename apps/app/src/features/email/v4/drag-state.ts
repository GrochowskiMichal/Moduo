// The rows being dragged in Mail v4's list (#drag, AC51): set on dragstart, cleared on
// dragend or a drop. A browser hides a drag's data until the drop, so the right panel's
// "Drop to link" targets and the in-page preview read the ids from here.

import { useSyncExternalStore } from "react";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

export type V4Drag = {
  ids: readonly string[];
  /** The dragged rows the list had (the targets follow their sender, not the open email's). */
  rows?: readonly MailThreadRow[];
  /** "Spring campaign: hero photos… and 1 more". */
  label: string;
  /** Where the preview follows the pointer (client px); null before the first move. */
  at: { x: number; y: number } | null;
};

let drag: V4Drag | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

export function startV4Drag(
  ids: readonly string[],
  label: string,
  rows?: readonly MailThreadRow[],
): void {
  drag = { ids, label, at: null, ...(rows ? { rows } : {}) };
  emit();
}

export function moveV4Drag(x: number, y: number): void {
  if (!drag || (drag.at && drag.at.x === x && drag.at.y === y)) return;
  drag = { ...drag, at: { x, y } };
  emit();
}

export function endV4Drag(): void {
  if (!drag) return;
  drag = null;
  emit();
}

export function currentV4Drag(): V4Drag | null {
  return drag;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useV4Drag(): V4Drag | null {
  return useSyncExternalStore(
    subscribe,
    () => drag,
    () => drag,
  );
}

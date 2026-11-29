// "Assigned to Tomasz" on a row you assigned this session (MV4-10, AC49). Tasks doesn't
// tell Mail yet which emails have a teammate's task (the Engine lane), so the marks live
// here, by thread id, and the row extras read them (use-row-extras.ts).

import { useSyncExternalStore } from "react";

let marks: Readonly<Record<string, string>> = {};
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

/** The row says "Assigned to {first name}". */
export function markAssigned(threadId: string, firstName: string): void {
  marks = { ...marks, [threadId]: firstName };
  emit();
}

/** Undo of an Assign: the row stops saying it. */
export function unmarkAssigned(threadId: string): void {
  if (!(threadId in marks)) return;
  const { [threadId]: _gone, ...rest } = marks;
  marks = rest;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Every mark, as one stable object between changes. */
export function useAssignedMarks(): Readonly<Record<string, string>> {
  return useSyncExternalStore(
    subscribe,
    () => marks,
    () => marks,
  );
}

export function resetAssignedMarksForTest(): void {
  marks = {};
  emit();
}

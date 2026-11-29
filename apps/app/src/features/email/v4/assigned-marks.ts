// "Assigned to Tomasz" on a row you assigned this session (MV4-10, AC49). Tasks doesn't
// tell Mail yet which emails have a teammate's task (the Engine lane), so the marks live
// here, by thread id, and the row extras read them (use-row-extras.ts). They are the
// signed-in person's: the next person to sign in sees none of them.

import { useSyncExternalStore } from "react";

const NONE: Readonly<Record<string, string>> = {};
let marks = NONE;
let owner: string | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

/** The row says "Assigned to {first name}", for the person who assigned it. */
export function markAssigned(userId: string | null, threadId: string, firstName: string): void {
  if (owner !== userId) marks = NONE;
  owner = userId;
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

/** The person's marks, as one stable object between changes. */
export function useAssignedMarks(userId: string | null): Readonly<Record<string, string>> {
  const read = () => (owner === userId ? marks : NONE);
  return useSyncExternalStore(subscribe, read, read);
}

export function resetAssignedMarksForTest(): void {
  marks = NONE;
  owner = null;
  emit();
}

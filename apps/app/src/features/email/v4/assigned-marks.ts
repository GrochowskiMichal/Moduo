// "Assigned to Tomasz" on a row you assigned this session (MV4-10, AC49). The rows' own
// read names a teammate's task once Tasks has it (`row-links.ts`); these marks say so at
// once, by thread id, and the row extras read them (use-row-extras.ts). They are the
// signed-in person's in one workspace: the next person to sign in, or the same person in
// another workspace, sees none of them (a thread id means nothing across workspaces).

import { useSyncExternalStore } from "react";

const NONE: Readonly<Record<string, string>> = {};
let marks = NONE;
let owner: string | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

const ownerKey = (userId: string | null, workspaceId: string | null) =>
  `${userId ?? ""}\u0000${workspaceId ?? ""}`;

/** The row says "Assigned to {first name}", for the person who assigned it, there. */
export function markAssigned(
  userId: string | null,
  threadId: string,
  firstName: string,
  workspaceId: string | null = null,
): void {
  const key = ownerKey(userId, workspaceId);
  if (owner !== key) marks = NONE;
  owner = key;
  marks = { ...marks, [threadId]: firstName };
  emit();
}

/** Undo of an Assign: the row stops saying it. */
export function unmarkAssigned(
  threadId: string,
  userId: string | null = null,
  workspaceId: string | null = null,
): void {
  if (owner !== ownerKey(userId, workspaceId) || !(threadId in marks)) return;
  const { [threadId]: _gone, ...rest } = marks;
  marks = rest;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The person's marks in the workspace, as one stable object between changes. */
export function useAssignedMarks(
  userId: string | null,
  workspaceId: string | null = null,
): Readonly<Record<string, string>> {
  const read = () => (owner === ownerKey(userId, workspaceId) ? marks : NONE);
  return useSyncExternalStore(subscribe, read, read);
}

export function resetAssignedMarksForTest(): void {
  marks = NONE;
  owner = null;
  emit();
}

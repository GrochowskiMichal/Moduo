// "<name> is on this" (salvaged from #323, TV-F6): which teammate's running
// Focus session is on which task right now. Runs are private; `focus_claims`
// answers only who is on what, for tasks I can see (the task gate), while
// their session is live (seen in the last 3 minutes). One store for the open
// workspace, polled by the app shell while the window is visible: Realtime
// can't carry it (each person reads only their own runs).
//
// For TV-U13 / TV-F7: read `useTaskClaim(workspaceId, taskId)` (names' user
// ids) and label it with `onThisLabel` in the panel header and on rows.

import { useEffect, useSyncExternalStore } from "react";

import { subscribeTick } from "../../lib/notices/tick";
import type { FocusClaim } from "./run-model";
const EMPTY = new Map<string, string[]>();
const NOBODY: readonly string[] = [];

/** Claims → task id → the teammates on it (in the order the server gave). */
export function runClaimsByTask(
  claims: FocusClaim[],
  selfId: string | null,
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const c of claims) {
    if (c.userId === selfId) continue;
    const list = map.get(c.taskId);
    if (!list) map.set(c.taskId, [c.userId]);
    else if (!list.includes(c.userId)) list.push(c.userId);
  }
  return map;
}

/** "Mike is on this" / "Mike and Ola are on this" / "Mike, Ola and Ada are on this". */
export function onThisLabel(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is on this`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} are on this`;
}

/** focus_claims' rows → claims (a malformed row is left out). */
function claimsFromRows(rows: unknown[]): FocusClaim[] {
  return rows.flatMap((r) => {
    const { user_id, task_id } = (r ?? {}) as { user_id?: unknown; task_id?: unknown };
    return typeof user_id === "string" && typeof task_id === "string"
      ? [{ userId: user_id, taskId: task_id }]
      : [];
  });
}

// ── the store ────────────────────────────────────────────────────────────────

let current: { workspaceId: string | null; byTask: Map<string, string[]> } = {
  workspaceId: null,
  byTask: EMPTY,
};
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Replace a workspace's claims (only while it's the one on screen). */
export function setRunClaims(workspaceId: string | null, byTask: Map<string, string[]>): void {
  if (workspaceId !== current.workspaceId) handedOut.clear();
  current = { workspaceId, byTask };
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot() {
  return current;
}

/** Who is on each task in `workspaceId` (empty for any other workspace). */
export function useRunClaims(workspaceId: string | null | undefined): Map<string, string[]> {
  const snap = useSyncExternalStore(subscribe, snapshot, snapshot);
  return workspaceId && snap.workspaceId === workspaceId ? snap.byTask : EMPTY;
}

/** Each task's claim list as last handed out, so an unchanged one keeps its identity. */
const handedOut = new Map<string, readonly string[]>();

function claimFor(workspaceId: string | null | undefined, taskId: string | null | undefined) {
  if (!workspaceId || !taskId || current.workspaceId !== workspaceId) return NOBODY;
  const ids = current.byTask.get(taskId);
  if (!ids || ids.length === 0) {
    handedOut.delete(taskId);
    return NOBODY;
  }
  const prev = handedOut.get(taskId);
  if (prev && prev.length === ids.length && prev.every((id, i) => id === ids[i])) return prev;
  handedOut.set(taskId, ids);
  return ids;
}

/**
 * The teammates (user ids) on one task right now; empty when nobody is. A row
 * redraws only when its own task's claim changes, not on every poll (TV-F7:
 * rows show "is on this", and the List's rows are memoised, TV-D11b).
 */
export function useTaskClaim(
  workspaceId: string | null | undefined,
  taskId: string | null | undefined,
): readonly string[] {
  const read = () => claimFor(workspaceId, taskId);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * Keep the open workspace's claims fresh: now, every minute while visible,
 * and on coming back to the window. Mounted once by the app shell.
 */
export function useRunClaimsPoll(
  load: ((workspaceId: string) => Promise<FocusClaim[]>) | null,
  workspaceId: string | null,
  selfId: string | null,
): void {
  useEffect(() => {
    if (!load || !workspaceId) {
      setRunClaims(null, EMPTY);
      return;
    }
    // A switch shows nothing from the last workspace while the new one loads.
    if (current.workspaceId !== workspaceId) setRunClaims(workspaceId, EMPTY);
    // The leader's minute tick carries focus_claims (DP-5) and shares it with
    // the other tabs; a failed tick keeps the last answer.
    return subscribeTick(workspaceId, "claims", (rows) =>
      setRunClaims(workspaceId, runClaimsByTask(claimsFromRows(rows), selfId)),
    );
  }, [load, workspaceId, selfId]);
}

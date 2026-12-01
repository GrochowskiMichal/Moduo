// The v4 rows' work flags on the real backend ("Task due Fri", "Assigned to Tomasz"):
// which tasks each email links to, from the row flags' one batched spine read per list
// window (`readLinkedKinds` in ui/mail-page-wiring.ts, which already fetches the link
// rows), joined with Tasks' live tasks (published by the Mail route's wiring hook). No
// read of its own. Kept per workspace: a switch drops the other workspace's links.

import { useMemo, useSyncExternalStore } from "react";

import type { MailRowExtras } from "./list-model";

/** What a row says about a task: its local due day, whether it's open, and the
 *  teammate's first name when it's someone else's. */
export type RowTaskFact = { due: string | null; open: boolean; assignee: string | null };

type State = {
  workspaceId: string | null;
  /** Task ids each thread links to. */
  linked: Readonly<Record<string, readonly string[]>>;
  tasks: ReadonlyMap<string, RowTaskFact>;
};

const EMPTY_LINKED: Readonly<Record<string, readonly string[]>> = {};
const EMPTY_TASKS: ReadonlyMap<string, RowTaskFact> = new Map();
let state: State = { workspaceId: null, linked: EMPTY_LINKED, tasks: EMPTY_TASKS };
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

/** The other workspace's links go when the workspace changes. */
function inWorkspace(workspaceId: string): State {
  return state.workspaceId === workspaceId
    ? state
    : { workspaceId, linked: EMPTY_LINKED, tasks: EMPTY_TASKS };
}

/** One window's answer: its threads' task ids replaced (none: dropped), others kept. */
export function publishLinkedTasks(
  workspaceId: string,
  threadIds: readonly string[],
  answer: Readonly<Record<string, readonly string[]>>,
): void {
  const base = inWorkspace(workspaceId);
  const next: Record<string, readonly string[]> = { ...base.linked };
  let changed = base !== state;
  for (const id of threadIds) {
    const tasks = answer[id] ?? [];
    const had = next[id];
    if (tasks.length > 0) {
      if (had && had.length === tasks.length && had.every((t, i) => t === tasks[i])) continue;
      next[id] = [...tasks];
      changed = true;
    } else if (had) {
      delete next[id];
      changed = true;
    }
  }
  if (!changed) return;
  state = { ...base, linked: next };
  emit();
}

/** Tasks' live tasks, as the rows read them. */
export function publishTaskFacts(
  workspaceId: string,
  tasks: ReadonlyMap<string, RowTaskFact>,
): void {
  state = { ...inWorkspace(workspaceId), tasks };
  emit();
}

/** The extras the links give: the email's first open task (its due day) and, when it is
 *  a teammate's, their name. */
export function rowExtrasFromLinks(
  linked: Readonly<Record<string, readonly string[]>>,
  tasks: ReadonlyMap<string, RowTaskFact>,
): Record<string, MailRowExtras> {
  const out: Record<string, MailRowExtras> = {};
  for (const [threadId, ids] of Object.entries(linked)) {
    const open = ids.map((id) => tasks.get(id)).find((t) => t?.open);
    if (!open) continue;
    out[threadId] = {
      task: { due: open.due },
      ...(open.assignee ? { assignedTo: open.assignee } : {}),
    };
  }
  return out;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const read = () => state;

const NONE: Readonly<Record<string, MailRowExtras>> = {};

/** The rows' link flags in this workspace (none when off, or for another workspace). */
export function useLinkedRowExtras(
  enabled: boolean,
  workspaceId: string | null,
): Readonly<Record<string, MailRowExtras>> {
  const s = useSyncExternalStore(subscribe, read, read);
  return useMemo(
    () =>
      enabled && workspaceId && s.workspaceId === workspaceId
        ? rowExtrasFromLinks(s.linked, s.tasks)
        : NONE,
    [enabled, workspaceId, s],
  );
}

export function resetRowLinksForTest(): void {
  state = { workspaceId: null, linked: EMPTY_LINKED, tasks: EMPTY_TASKS };
  emit();
}

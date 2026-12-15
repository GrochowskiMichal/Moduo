/**
 * A result's actions in the bar (SN-5): what's under the highlight, the action list Tab opens,
 * ⌘↵ into the right panel, and running an action. The list itself is `lib/actions/item-actions`.
 */
import type { SearchHit } from "@contracts/search";
import { isClosedTask } from "@contracts/vocabularies";
import type { KeyboardEvent } from "react";

import {
  type ItemActionContext,
  type ItemActionDef,
  type ItemRef,
  runnableActions,
} from "../../../../lib/actions/item-actions";
import { findWorkspaceStore } from "../../../../lib/sync/store";
import { useAuth } from "../../../../providers/auth-provider";
import { useWorkspace } from "../../../../providers/workspace-provider";
import { canPeek, panelModuleAt } from "../../panel-peek";
import { actionValue } from "./find-actions";
import type { useFind } from "./use-find";

/** The result whose actions show, and the highlight to go back to. */
export type ResultActionsOpen = { item: ItemRef; hit: SearchHit; from: string };

const NO_HITS: readonly SearchHit[] = [];

type Args = {
  /** Find is the bar's verb (New has no results). */
  on: boolean;
  open: ResultActionsOpen | null;
  setOpen: (next: ResultActionsOpen) => void;
  selected: string;
  setSelected: (value: string) => void;
  rows: readonly SearchHit[];
  find: Pick<ReturnType<typeof useFind>, "openRow" | "taskIds" | "recent">;
  pathname: string;
  userId: string | null;
  onClose: () => void;
  isMac: boolean;
};

export function useResultActions(a: Args) {
  const { runtime } = useAuth();
  const { selectedWorkspaceId, modulePermissions } = useWorkspace();

  const highlighted =
    a.on && !a.open ? hitForValue(a.selected, a.rows, a.find.recent?.rows ?? NO_HITS) : null;

  // A task's own status, from this computer's copy (search knows only its project's).
  const closedInCopy = (taskId: string): boolean => {
    if (!runtime || !selectedWorkspaceId) return false;
    const copy = findWorkspaceStore(runtime, selectedWorkspaceId)?.getSnapshot().bundle.tasks;
    const task = copy?.find((t) => t.id === taskId);
    return task ? isClosedTask(task) : false;
  };

  const contextFor = (hit: SearchHit): ItemActionContext => ({
    permission: (module) => modulePermissions[module] ?? "none",
    open: (where) => a.find.openRow(hit, where),
    canOpenInPanel: panelModuleAt(a.pathname) !== null && canPeek(hit.entity_type),
    completeTask: async (taskId) => {
      if (!runtime || !selectedWorkspaceId) throw new Error("No workspace to finish it in.");
      // Loaded on use: the bar's chunk carries Tasks' write path only when it runs.
      const { completeReferencedTask } =
        await import("../../../../features/spine/references/complete-task");
      await completeReferencedTask({
        runtime,
        workspaceId: selectedWorkspaceId,
        userId: a.userId,
        taskId,
        done: true,
        // The bar is gone by now: say Done, with Undo, even for a task on its own.
        sayLone: true,
      });
    },
  });

  const itemOf = (hit: SearchHit): ItemRef => ({
    type: hit.entity_type,
    id: hit.entity_id,
    title: hit.title,
    handle: hit.entity_type === "task" ? a.find.taskIds?.get(hit.entity_id) : null,
    archived: hit.archived,
    closed: hit.entity_type === "task" ? closedInCopy(hit.entity_id) : false,
  });

  const show = (hit: SearchHit) => {
    const item = itemOf(hit);
    const first = runnableActions(item, contextFor(hit))[0];
    a.setOpen({ item, hit, from: a.selected });
    if (first) a.setSelected(actionValue(first.id));
  };

  const run = (action: ItemActionDef) => {
    if (!a.open || !action.run) return;
    // Open and Open in the right panel close the bar through the open path; the rest
    // close it first, so focus is back where it was when they report.
    if (action.id !== "open" && action.id !== "open-panel") a.onClose();
    void action.run(a.open.item, contextFor(a.open.hit));
  };

  /** ⌘↵ and Tab on a result; true when the key was the bar's. */
  const onKey = (e: KeyboardEvent<HTMLInputElement>): boolean => {
    if (!a.on || e.altKey || e.shiftKey) return false;
    const mod = a.isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (e.key === "Enter" && mod) {
      // In the actions ↵ runs one; ⌘↵ there does nothing rather than open something else.
      if (!a.open && highlighted) a.find.openRow(highlighted, "panel");
      return !!a.open || !!highlighted;
    }
    if (e.key !== "Tab" || e.metaKey || e.ctrlKey) return false;
    if (a.open) return true;
    if (!highlighted) return false;
    show(highlighted);
    return true;
  };

  const list =
    a.on && a.open
      ? { item: a.open.item, actions: runnableActions(a.open.item, contextFor(a.open.hit)) }
      : null;

  return {
    highlighted,
    list,
    run,
    onKey,
    canPanel: highlighted ? contextFor(highlighted).canOpenInPanel : false,
  };
}

/** The result a cmdk value names (`entity:task:<id>`, `recent:task:<id>`), from what's drawn. */
export function hitForValue(
  value: string,
  rows: readonly SearchHit[],
  recent: readonly SearchHit[],
): SearchHit | null {
  const m = /^(entity|recent):([^:]+):(.+)$/i.exec(value);
  if (!m) return null;
  const pool = m[1].toLowerCase() === "recent" ? recent : rows;
  const type = m[2].toLowerCase();
  const id = m[3].toLowerCase();
  return (
    pool.find((r) => r.entity_type.toLowerCase() === type && r.entity_id.toLowerCase() === id) ??
    null
  );
}

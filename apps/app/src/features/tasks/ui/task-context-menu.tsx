// The one context menu for a task, wherever it shows (tasks-v3 §5: "one
// context menu for rows, cards and bars"; TV-U11 moved it out of the List's
// row so the Board's card opens the same one). It takes the task, its facts
// and id-taking callbacks only (TV-D11b: a memoised row or card never holds
// the module API or a whole list).

import { isClosedTask, taskCategoryOf } from "@contracts/vocabularies";
import { type ReactNode, useRef } from "react";
import { toast } from "sonner";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../../../components/ui/context-menu";
import {
  itemAction,
  type ItemActionId,
  itemActionKeyLabel,
  itemActionName,
} from "../../../lib/actions/item-actions";
import { isMacPlatform } from "../../../lib/hotkeys/use-app-hotkeys";
import { taskLinkId } from "../../../lib/task-handle";
import { taskUrl } from "../../../lib/web-origin";
import { LEVEL_OPTIONS } from "../helpers";
import type { EnergyLevel, PriorityLevel, Task } from "../model";
import { handleLabel } from "../row-layout";
import { AssignContextMenu } from "./assign-context-menu";
import type { TaskFacts, TaskRowActions } from "./row-facts";
import { SelectionAware } from "./selection-menu";

/**
 * The ids this menu draws, read from the one action list (SN-11): the full menu's, then the
 * read-only lane's. item-actions.test.ts checks every one is in the list.
 */
export const TASK_MENU_ACTIONS: readonly ItemActionId[] = [
  "rename",
  "mark-done",
  "status",
  "focus-on",
  "add-to-focus",
  "skip-occurrence",
  "schedule",
  "set-due",
  "move-to-project",
  "detach",
  "assign",
  "priority",
  "energy",
  "copy-link",
  "delete",
  "open",
  "copy-text",
];

/** A task action's name from the list, in the state the task is in. */
const name = (id: ItemActionId, state?: string | null) =>
  itemActionName(itemAction("task", id), { state });

/** A task action's key from the list, as this computer writes it. */
const keyOf = (id: ItemActionId) => itemActionKeyLabel(itemAction("task", id), isMacPlatform());

/** Which inline menu or popover the keyboard (or this menu) asks to open. */
export type TaskCommand = "bucket" | "schedule" | "due" | "status";

/** Finish an open task, or reopen a closed one (To do): the glyph, Space, `x`. */
export function activateTask(task: Task, actions: TaskRowActions): void {
  if (!isClosedTask(task)) {
    actions.toggleDone(task);
    return;
  }
  // Done goes back the way it always has; Won't do reopens to To do too.
  if (taskCategoryOf(task) === "done") actions.toggleDone(task);
  else actions.setTaskStatus(task.id, { category: "todo" });
}

/**
 * A task's right-click menu. Read-only (research §9): Open · Copy link ·
 * Copy as text. Otherwise the full menu; items that hand focus to something
 * inside the row or card (the title editor, a chip's popover) run once the
 * menu has closed, or Radix's focus return would close what they opened.
 */
export function TaskContextMenu({
  task,
  facts,
  canEdit,
  taskKey = null,
  actions,
  onOpen,
  onRename,
  onRequestCommand,
  children,
}: {
  task: Task;
  facts: Pick<TaskFacts, "queued">;
  canEdit: boolean;
  /** The workspace's task key ("MOD"): the link names the handle. */
  taskKey?: string | null;
  actions: TaskRowActions;
  onOpen: (taskId: string) => void;
  onRename: (taskId: string) => void;
  onRequestCommand: (taskId: string, command: TaskCommand) => void;
  /** The row or card: the menu's trigger. */
  children: ReactNode;
}) {
  const pendingMenuAction = useRef<(() => void) | null>(null);
  const afterMenuClose = (action: () => void) => {
    pendingMenuAction.current = action;
  };
  const handle = handleLabel(taskKey, task.number);
  const done = taskCategoryOf(task) === "done";
  const closed = isClosedTask(task);

  const copyLink = () => {
    // The handle when it has one (MOD-28), on the web's origin even on desktop.
    const url = taskUrl(taskLinkId(taskKey, task));
    void navigator.clipboard?.writeText(url).then(
      () => toast("Link copied"),
      () => toast.error("Couldn’t copy."),
    );
  };
  const copyText = () => {
    const text = handle ? `${task.title || "Untitled"} (${handle})` : task.title || "Untitled";
    void navigator.clipboard?.writeText(text).then(
      () => toast("Copied"),
      () => toast.error("Couldn’t copy."),
    );
  };

  if (!canEdit) {
    return (
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent className="w-48">
          <ContextMenuItem onSelect={() => onOpen(task.id)}>{name("open")}</ContextMenuItem>
          <ContextMenuItem onSelect={copyLink}>{name("copy-link")}</ContextMenuItem>
          <ContextMenuItem onSelect={copyText}>{name("copy-text")}</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        className="w-48"
        onCloseAutoFocus={(e) => {
          const action = pendingMenuAction.current;
          if (!action) return;
          pendingMenuAction.current = null;
          e.preventDefault(); // the editor or popover takes focus, not the view
          action();
        }}
      >
        {/* A task of a selection: the menu acts on the selection (TV-U12). */}
        <SelectionAware taskId={task.id} afterClose={afterMenuClose}>
          <ContextMenuItem onSelect={() => afterMenuClose(() => onRename(task.id))}>
            {name("rename")}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => activateTask(task, actions)}>
            {name("mark-done", done ? "done" : closed ? "closed" : null)}
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => afterMenuClose(() => onRequestCommand(task.id, "status"))}
          >
            {name("status")}
          </ContextMenuItem>
          {!closed && task.status !== "archived" ? (
            <>
              <ContextMenuItem onSelect={() => actions.focusOnTask(task.id)}>
                {name("focus-on")}
                <ContextMenuShortcut>{keyOf("focus-on")}</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => actions.toggleQueue(task.id)}>
                {name("add-to-focus", facts.queued ? "on" : null)}
                <ContextMenuShortcut>{keyOf("add-to-focus")}</ContextMenuShortcut>
              </ContextMenuItem>
            </>
          ) : null}
          {task.recurrence && !closed ? (
            <ContextMenuItem onSelect={() => actions.skipOccurrence(task.id)}>
              {name("skip-occurrence")}
            </ContextMenuItem>
          ) : null}
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() => afterMenuClose(() => onRequestCommand(task.id, "schedule"))}
          >
            {name("schedule")}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => afterMenuClose(() => onRequestCommand(task.id, "due"))}>
            {name("set-due")}
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => afterMenuClose(() => onRequestCommand(task.id, "bucket"))}
          >
            {name("move-to-project")}
          </ContextMenuItem>
          {task.parentId ? (
            <ContextMenuItem onSelect={() => actions.setTaskParent(task.id, null)}>
              {name("detach")}
            </ContextMenuItem>
          ) : null}
          <ContextMenuSeparator />
          <AssignContextMenu task={task} patchTask={actions.patchTask} />
          <ContextMenuSub>
            <ContextMenuSubTrigger>{name("priority")}</ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuRadioGroup
                value={task.priority ?? "none"}
                onValueChange={(v) =>
                  actions.patchTask(task.id, {
                    priority: v === "none" ? null : (v as PriorityLevel),
                  })
                }
              >
                <ContextMenuRadioItem value="none">None</ContextMenuRadioItem>
                {LEVEL_OPTIONS.map((l) => (
                  <ContextMenuRadioItem key={l.value} value={l.value}>
                    {l.label}
                  </ContextMenuRadioItem>
                ))}
              </ContextMenuRadioGroup>
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuSub>
            <ContextMenuSubTrigger>{name("energy")}</ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuRadioGroup
                value={task.energyLevel ?? "none"}
                onValueChange={(v) =>
                  actions.patchTask(task.id, {
                    energyLevel: v === "none" ? null : (v as EnergyLevel),
                  })
                }
              >
                <ContextMenuRadioItem value="none">None</ContextMenuRadioItem>
                {LEVEL_OPTIONS.map((l) => (
                  <ContextMenuRadioItem key={l.value} value={l.value}>
                    {l.label}
                  </ContextMenuRadioItem>
                ))}
              </ContextMenuRadioGroup>
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={copyLink}>{name("copy-link")}</ContextMenuItem>
          <ContextMenuItem variant="destructive" onSelect={() => actions.deleteTask(task.id)}>
            {name("delete")}
          </ContextMenuItem>
        </SelectionAware>
      </ContextMenuContent>
    </ContextMenu>
  );
}

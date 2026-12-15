// Right-clicking a task of a selection acts on the selection (TV-U12; 82a:
// "the same menu as right-clicking a selection"). The page publishes its
// selection's actions here; the one context menu (`task-context-menu.tsx`)
// reads them only while it's open, so no row redraws when the selection
// changes (TV-D11b).

import { useSyncExternalStore } from "react";

import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from "../../../components/ui/context-menu";
import {
  itemAction,
  type ItemActionId,
  itemActionKeyLabel,
  itemActionName,
} from "../../../lib/actions/item-actions";
import { isMacPlatform } from "../../../lib/hotkeys/use-app-hotkeys";
import { tasksWord } from "../bulk";
import type { BulkPickerKind } from "./use-bulk-actions";

export type SelectionMenu = {
  ids: ReadonlySet<string>;
  /** Every selected task is closed: Complete reads Reopen. */
  allClosed: boolean;
  /** Section and Team have something to offer. */
  sections: boolean;
  teams: boolean;
  complete: () => void;
  focus: () => void;
  remove: () => void;
  open: (kind: BulkPickerKind) => void;
};

let current: SelectionMenu | null = null;
const listeners = new Set<() => void>();

/** The page's selection, or null when one task (or none) is selected. */
export function publishSelectionMenu(menu: SelectionMenu | null): void {
  if (current === menu) return;
  current = menu;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The selection's menu when `taskId` is one of two or more selected, else null. */
export function useSelectionMenuFor(taskId: string): SelectionMenu | null {
  const menu = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  return menu && menu.ids.size >= 2 && menu.ids.has(taskId) ? menu : null;
}

/** The ids this menu draws, from the one action list (SN-11; item-actions.test.ts). */
export const SELECTION_MENU_ACTIONS: readonly ItemActionId[] = [
  "mark-done",
  "add-to-focus",
  "assign",
  "tag",
  "set-due",
  "move-to-project",
  "status",
  "section",
  "priority",
  "waiting",
  "team",
  "delete",
];

/** A task action's name as the selection's menu writes it (SN-11 `variants`). */
const name = (id: ItemActionId, state?: string | null) =>
  itemActionName(itemAction("task", id), { on: "selection", state });

/** A task action's key as the selection's menu writes it. */
function Key({ id }: { id: ItemActionId }) {
  const key = itemActionKeyLabel(itemAction("task", id), isMacPlatform(), "selection");
  return key ? <ContextMenuShortcut>{key}</ContextMenuShortcut> : null;
}

/**
 * The selection's items: the bar's row and its More, with their keys. A
 * picker opens once the menu has closed (`afterClose`), or the menu's focus
 * return would take the keys from it.
 */
export function SelectionMenuItems({
  menu,
  afterClose,
}: {
  menu: SelectionMenu;
  afterClose: (action: () => void) => void;
}) {
  const pick = (kind: BulkPickerKind) => () => afterClose(() => menu.open(kind));
  return (
    <>
      <ContextMenuItem onSelect={menu.complete}>
        {name("mark-done", menu.allClosed ? "closed" : null)} {tasksWord(menu.ids.size)}
        <Key id="mark-done" />
      </ContextMenuItem>
      <ContextMenuItem onSelect={menu.focus}>
        {name("add-to-focus")}
        <Key id="add-to-focus" />
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={pick("assign")}>
        {name("assign")}
        <Key id="assign" />
      </ContextMenuItem>
      <ContextMenuItem onSelect={pick("tag")}>
        {name("tag")}
        <Key id="tag" />
      </ContextMenuItem>
      <ContextMenuItem onSelect={pick("date")}>
        {name("set-due")}
        <Key id="set-due" />
      </ContextMenuItem>
      <ContextMenuItem onSelect={pick("move")}>
        {name("move-to-project")}
        <Key id="move-to-project" />
      </ContextMenuItem>
      <ContextMenuItem onSelect={pick("status")}>
        {name("status")}
        <Key id="status" />
      </ContextMenuItem>
      <ContextMenuItem disabled={!menu.sections} onSelect={pick("section")}>
        {name("section")}
      </ContextMenuItem>
      <ContextMenuItem onSelect={pick("priority")}>
        {name("priority")}
        <Key id="priority" />
      </ContextMenuItem>
      <ContextMenuItem onSelect={pick("waiting")}>{name("waiting")}</ContextMenuItem>
      <ContextMenuItem disabled={!menu.teams} onSelect={pick("team")}>
        {name("team")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onSelect={menu.remove}>
        {name("delete")} {tasksWord(menu.ids.size)}
        <Key id="delete" />
      </ContextMenuItem>
    </>
  );
}

/** The menu's items: the selection's, when this task is one of several selected. */
export function SelectionAware({
  taskId,
  afterClose,
  children,
}: {
  taskId: string;
  afterClose: (action: () => void) => void;
  children: React.ReactNode;
}) {
  const menu = useSelectionMenuFor(taskId);
  return menu ? <SelectionMenuItems menu={menu} afterClose={afterClose} /> : children;
}

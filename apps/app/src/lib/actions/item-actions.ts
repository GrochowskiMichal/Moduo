// The one action list (specs/search-and-new.md §6, Assumption 13; SN-5). Every action on a
// kind of item is defined here once, with one name, one icon and one key, and every surface
// that offers it reads it from here: the bar's actions on a result (Tab, frame #find-actions)
// now; right-click menus, bottom-bar mode rows, the ? sheet and Moduo Native's menus as
// SN-11 moves them on.
//
// An action's key is never written here: `key` names a command in the key table
// (lib/keymap/commands.json), so a person's own keys (SN-2) show wherever the action does.
// The bar's own Open and Open in the right panel are the exception: ↵ and ⌘↵ are the bar's
// fixed keys, as Esc and ↵ are fixed in the table. An action whose key isn't in the table
// yet (Tasks' list keys live in features/tasks/ui/list-keys.ts) has none until SN-11 puts it
// there; the frame draws "Mark done" without one.
//
// `run` is only given where the action can run from outside its module, and `can` checks
// permission the way that module's own menu does (Tasks: its read-only menu has Open and
// Copy link only). A surface shows an action only when it has a `run` and `can` passes.

import type { ModulePermission } from "@contracts/vocabularies";
import {
  Archive,
  ArrowUpRight,
  CircleCheck,
  Clock,
  Copy,
  CopyPlus,
  FolderInput,
  ListTodo,
  type LucideIcon,
  Mail,
  PanelRight,
  Pin,
  Reply,
  Target,
  Trash2,
  Video,
} from "lucide-react";
import { toast } from "sonner";

import { entityOpenTarget } from "../entity-open";
import { keysFor } from "../hotkeys";
import { liveDef } from "../hotkeys/live-def";
import type { HotkeyBinding } from "../hotkeys/registry";
import { formatKey } from "../keymap/format";
import type { CommandId, PositionalCommandId } from "../keymap/table";
import { taskUrl, webOrigin } from "../web-origin";

/** The kinds of item the list covers (§6). */
export const ITEM_KINDS = [
  "task",
  "project",
  "note",
  "event",
  "email",
  "person",
  "company",
  "message",
  "channel",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** The spine's entity types (search_all's, the links', entity-open's) by kind. */
const KIND_OF_TYPE: Record<string, ItemKind> = {
  task: "task",
  project: "project",
  bucket: "project",
  note: "note",
  event: "event",
  email: "email",
  email_thread: "email",
  contact: "person",
  company: "company",
  chat_message: "message",
  chat_channel: "channel",
};

/** An entity type's kind, or null for one the list doesn't cover. */
export function itemKindOf(entityType: string): ItemKind | null {
  return Object.hasOwn(KIND_OF_TYPE, entityType) ? KIND_OF_TYPE[entityType] : null;
}

/** The item an action runs on: what a search row or a menu's row knows about it. */
export type ItemRef = {
  /** The spine's entity type (`task`, `bucket`, `email_thread`, …). */
  type: string;
  id: string;
  title: string;
  /** A task's handle (MOD-142): its link names it. */
  handle?: string | null;
  archived?: boolean;
  /** A task that is done or closed (Tasks' menu offers Mark not done or Reopen there). */
  closed?: boolean;
};

/** Where an open goes: the item's own page, or the right panel beside what you're on. */
export type OpenWhere = "page" | "panel";

/** What the surface running an action hands it. */
export type ItemActionContext = {
  /** The reader's lane per module (the role matrix's none/view/edit/admin). */
  permission: (module: "tasks" | "notes" | "calendar" | "contacts" | "chat") => ModulePermission;
  /** The surface's own open (the bar records the pick and closes first). */
  open: (where: OpenWhere) => void;
  /** Whether "Open in the right panel" can land where you are (Home has no panel). */
  canOpenInPanel: boolean;
  /**
   * Tasks' check-off from outside Tasks (the shared store's, with its Undo). Passed in by the
   * surface: lib can't reach into features.
   */
  completeTask: (taskId: string) => Promise<void>;
};

/** Where an action's key comes from. */
export type ItemActionKey =
  /** A command in the key table: its key as the person has it now. */
  | { command: Exclude<CommandId, PositionalCommandId> }
  /** One of the bar's fixed keys (↵, ⌘↵). */
  | { fixed: HotkeyBinding };

export type ItemActionId =
  | "open"
  | "open-panel"
  | "copy-link"
  | "mark-done"
  | "add-to-focus"
  | "move-to-project"
  | "copy"
  | "duplicate"
  | "add-meet"
  | "delete"
  | "done"
  | "snooze"
  | "make-task"
  | "reply"
  | "pin"
  | "unread"
  | "move-to";

export type ItemActionDef = {
  id: ItemActionId;
  /** The one name, sentence case, as every surface shows it. */
  label: string;
  icon: LucideIcon;
  key?: ItemActionKey;
  /** Whether this reader may run it on this item (as the module's menu decides). */
  can?: (item: ItemRef, ctx: ItemActionContext) => boolean;
  /** Runs it from anywhere. Absent: only the module's own surfaces run it (SN-11). */
  run?: (item: ItemRef, ctx: ItemActionContext) => void | Promise<void>;
};

const canEdit = (lane: ModulePermission) => lane === "edit" || lane === "admin";

/** The link someone else can open: a task by its handle, anything else by its deep link. */
export function itemLink(item: ItemRef): string | null {
  const kind = itemKindOf(item.type);
  if (kind === "task") return taskUrl(item.handle || item.id);
  // Mail lives on this computer: a thread's address opens for nobody else.
  if (kind === "email") return null;
  const target = entityOpenTarget(item.type, item.id);
  if (!target) return null;
  const query = new URLSearchParams(target.search ?? {}).toString();
  return `${webOrigin()}${target.to}${query ? `?${query}` : ""}`;
}

// The actions every item has, first (spec §2.3; frame #find-actions).
const OPEN: ItemActionDef = {
  id: "open",
  label: "Open",
  icon: ArrowUpRight,
  key: { fixed: "Enter" },
  run: (_item, ctx) => ctx.open("page"),
};

const OPEN_PANEL: ItemActionDef = {
  id: "open-panel",
  label: "Open in the right panel",
  icon: PanelRight,
  key: { fixed: "Mod+Enter" },
  can: (_item, ctx) => ctx.canOpenInPanel,
  run: (_item, ctx) => ctx.open("panel"),
};

const COPY_LINK: ItemActionDef = {
  id: "copy-link",
  label: "Copy link",
  icon: Copy,
  can: (item) => itemLink(item) !== null,
  run: (item) => {
    const url = itemLink(item);
    if (!url) return;
    void navigator.clipboard?.writeText(url).then(
      () => toast("Link copied"),
      () => toast.error("Couldn’t copy."),
    );
  },
};

export const COMMON_ACTIONS: readonly ItemActionDef[] = [OPEN, OPEN_PANEL, COPY_LINK];

/** Finish a task from outside Tasks; the surface supplies the write (TV-H1). */
async function markTaskDone(item: ItemRef, ctx: ItemActionContext): Promise<void> {
  try {
    await ctx.completeTask(item.id);
  } catch {
    toast.error("Couldn’t mark it done.");
  }
}

/**
 * Each kind's own actions, after the common ones. Names and keys are today's menus' (Tasks'
 * context menu, Calendar's event menu, Mail's keys, Notes' row menu); SN-11 moves those menus
 * onto this list. Snooze is H for every kind that snoozes (Chat call 27).
 */
export const ITEM_ACTIONS: Readonly<Record<ItemKind, readonly ItemActionDef[]>> = {
  task: [
    {
      id: "mark-done",
      label: "Mark done",
      icon: CircleCheck,
      can: (item, ctx) => !item.archived && !item.closed && canEdit(ctx.permission("tasks")),
      run: markTaskDone,
    },
    { id: "add-to-focus", label: "Add to Focus", icon: Target },
    { id: "move-to-project", label: "Move to project…", icon: FolderInput },
  ],
  project: [],
  note: [
    { id: "duplicate", label: "Duplicate", icon: CopyPlus },
    { id: "move-to", label: "Move to…", icon: FolderInput },
    { id: "delete", label: "Delete", icon: Trash2 },
  ],
  event: [
    { id: "copy", label: "Copy", icon: Copy, key: { command: "calendar.copy" } },
    { id: "duplicate", label: "Duplicate", icon: CopyPlus, key: { command: "calendar.duplicate" } },
    {
      id: "add-meet",
      label: "Add a Meet link",
      icon: Video,
      key: { command: "calendar.add-meet" },
    },
    { id: "delete", label: "Delete", icon: Trash2, key: { command: "calendar.delete" } },
  ],
  email: [
    { id: "done", label: "Done", icon: Archive, key: { command: "email.archive" } },
    { id: "snooze", label: "Snooze", icon: Clock, key: { command: "email.snooze" } },
    { id: "make-task", label: "Make a task", icon: ListTodo, key: { command: "email.convert" } },
    { id: "reply", label: "Reply", icon: Reply, key: { command: "email.reply" } },
    { id: "pin", label: "Pin", icon: Pin, key: { command: "email.pin" } },
    { id: "unread", label: "Mark unread / read", icon: Mail, key: { command: "email.unread" } },
  ],
  person: [],
  company: [],
  message: [],
  channel: [],
};

/** Every action an item of this type has, in order: the common ones, then its kind's. */
export function actionsForType(entityType: string): readonly ItemActionDef[] {
  const kind = itemKindOf(entityType);
  return kind ? [...COMMON_ACTIONS, ...ITEM_ACTIONS[kind]] : COMMON_ACTIONS;
}

/** The actions a surface outside the module can offer on this item now. */
export function runnableActions(item: ItemRef, ctx: ItemActionContext): ItemActionDef[] {
  return actionsForType(item.type).filter(
    (a): a is ItemActionDef & Required<Pick<ItemActionDef, "run">> =>
      !!a.run && (a.can?.(item, ctx) ?? true),
  );
}

/** An action's key as the person has it now ("⌘↵", "H"), or null when it has none. */
export function itemActionKeyLabel(action: ItemActionDef, isMac: boolean): string | null {
  const key = action.key;
  if (!key) return null;
  if ("fixed" in key) return formatKey(key.fixed, isMac);
  const first = keysFor(liveDef(key.command), isMac)[0];
  return first ? formatKey(first, isMac) : null;
}

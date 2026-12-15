// The one action list (specs/search-and-new.md §6, Assumption 13; SN-5, SN-11). Every action
// on a kind of item is defined here once, with one name, one icon and one key, and every
// surface that offers it reads it from here: the bar's actions on a result (Tab, frame
// #find-actions), the modules' right-click and ⋯ menus and the bottom bar's mode rows (SN-11).
// The ? sheet reads the key table itself; Moduo Native's menus follow in SN-N4.
//
// A surface keeps its own order, grouping, icons and look (SN-11: "only the source of the
// name and key changes"); it asks this list for each action's name and key.
//
// An action's key is never written by a surface. `key` names a command in the key table
// (lib/keymap/commands.json), so a person's own keys (SN-2) show wherever the action does.
// `fixed` is a key the table doesn't hold yet: the bar's own ↵ and ⌘↵, and the keys Tasks'
// List (features/tasks/ui/list-keys.ts), its Inbox triage and Chat's messages handle in code.
// Those can't be rebound, so they stay fixed here until their handlers read the table.
//
// Where a surface draws an action under another name or key today (a mode row's short
// "Focus", a selection's ⌫ beside one task's ⌘⌫), `variants` holds it, here and only here,
// until the designer settles one name (SN-11's questions). `states` names an action whose
// name follows the item ("Add to Focus" / "Remove from Focus").
//
// `run` is only given where the action can run from outside its module, and `can` checks
// permission the way that module's own menu does (Tasks: its read-only menu has Open and
// Copy link only). The bar shows an action only when it has a `run` and `can` passes; an
// action without a `run` is named here for the modules' own surfaces.

import type { ModulePermission } from "@contracts/vocabularies";
import {
  AlarmClock,
  Archive,
  ArrowUpRight,
  AtSign,
  Ban,
  Calendar,
  CalendarClock,
  CalendarX,
  Check,
  CheckSquare,
  CircleCheck,
  CircleDot,
  Clock,
  Copy,
  CopyPlus,
  CornerUpLeft,
  Crosshair,
  Download,
  FilePlus,
  FileText,
  Flag,
  FolderInput,
  FolderTree,
  Forward,
  Globe,
  Hash,
  Hourglass,
  Inbox,
  Link2,
  ListTodo,
  type LucideIcon,
  Mail,
  MessageSquare,
  MessageSquareLock,
  MoveHorizontal,
  PanelRight,
  Pencil,
  Pin,
  Reply,
  Rows3,
  Share2,
  SignalHigh,
  SkipForward,
  Smile,
  SmilePlus,
  Star,
  Target,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Type,
  Unlink,
  Users,
  Video,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { entityOpenTarget } from "../entity-open";
import { keysFor } from "../hotkeys";
import { liveDef } from "../hotkeys/live-def";
import { type HotkeyBinding, HOTKEYS } from "../hotkeys/registry";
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
  /**
   * A command in the key table: its key as the person has it now. `show` picks which of
   * the command's keys a surface writes when it has several (Delete's ⌫ over its #), as
   * long as the person still has it.
   */
  | { command: Exclude<CommandId, PositionalCommandId>; show?: HotkeyBinding }
  /** A key the table doesn't hold (the bar's ↵ and ⌘↵, keys handled in a module's code). */
  | { fixed: HotkeyBinding };

export type ItemActionId =
  // Every kind's (COMMON_ACTIONS)
  | "open"
  | "open-panel"
  | "copy-link"
  // Shared by several kinds
  | "delete"
  | "duplicate"
  | "snooze"
  | "make-task"
  | "pin"
  | "unread"
  | "move-to"
  | "copy"
  // Tasks
  | "rename"
  | "mark-done"
  | "status"
  | "focus-on"
  | "add-to-focus"
  | "skip-occurrence"
  | "schedule"
  | "set-due"
  | "move-to-project"
  | "detach"
  | "assign"
  | "tag"
  | "section"
  | "priority"
  | "energy"
  | "waiting"
  | "team"
  | "copy-text"
  | "accept"
  | "decline"
  | "mark-duplicate"
  // Notes
  | "favorite"
  | "subpage"
  | "change-icon"
  | "export"
  | "export-tree"
  | "share"
  | "publish"
  | "full-width"
  | "archive"
  // Calendar
  | "add-meet"
  | "private"
  | "move-calendar"
  | "link"
  | "release-holds"
  // Mail
  | "done"
  | "set-aside"
  | "reply"
  | "move"
  | "spam"
  // Contacts
  | "start-conversation"
  | "share-vcard"
  // Chat
  | "customize-reactions"
  | "reply-privately"
  | "reply-to"
  | "wrap-up"
  | "make-note"
  | "decision"
  | "remind"
  | "forward"
  | "remove-preview"
  | "edit";

/** The surfaces that draw an action under another name or key today (see the header). */
export type ItemActionSurface =
  /** A right-click menu on several selected items. */
  | "selection"
  /** The bottom bar's mode row while several are selected (bottom-bar-mode.ts). */
  | "row";

export type ItemActionVariant = {
  label?: string;
  /** Another key there; null: none drawn there. */
  key?: ItemActionKey | null;
};

export type ItemActionDef = {
  id: ItemActionId;
  /** The one name, sentence case, as every surface shows it. */
  label: string;
  icon: LucideIcon;
  key?: ItemActionKey;
  /** Its name while the item is in another state ("on": Remove from Focus, Unpin). */
  states?: Readonly<Record<string, string>>;
  /** Another name or key a surface draws today, until the designer settles one (SN-11). */
  variants?: Readonly<Partial<Record<ItemActionSurface, ItemActionVariant>>>;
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

const DELETE: ItemActionDef = { id: "delete", label: "Delete", icon: Trash2 };

/**
 * Each kind's own actions, after the common ones, with the names and keys today's menus and
 * mode rows draw: Tasks' context menu, selection menu, bulk row and Inbox triage row;
 * Notes' row menu; Calendar's event menu; Mail's mode rows; Contacts' ⋯ menus; Chat's
 * message menu and selection row. Snooze is H for every kind that snoozes (Chat call 27).
 */
export const ITEM_ACTIONS: Readonly<Record<ItemKind, readonly ItemActionDef[]>> = {
  task: [
    { id: "rename", label: "Rename", icon: Pencil },
    {
      id: "mark-done",
      label: "Mark done",
      icon: CircleCheck,
      key: { fixed: "Space" },
      states: { done: "Mark not done", closed: "Reopen" },
      variants: { selection: { label: "Complete" }, row: { label: "Complete" } },
      can: (item, ctx) => !item.archived && !item.closed && canEdit(ctx.permission("tasks")),
      run: markTaskDone,
    },
    {
      id: "status",
      label: "Status…",
      icon: CircleDot,
      key: { fixed: "Shift+S" },
      variants: { row: { label: "Status" } },
    },
    { id: "focus-on", label: "Focus on this", icon: Crosshair, key: { fixed: "Shift+F" } },
    {
      id: "add-to-focus",
      label: "Add to Focus",
      icon: Target,
      key: { fixed: "Q" },
      states: { on: "Remove from Focus" },
      variants: { selection: { label: "Focus" }, row: { label: "Focus" } },
    },
    { id: "skip-occurrence", label: "Skip occurrence", icon: SkipForward },
    { id: "schedule", label: "Schedule…", icon: CalendarClock, key: { fixed: "S" } },
    {
      id: "set-due",
      label: "Set due date…",
      icon: Calendar,
      key: { fixed: "D" },
      variants: { selection: { label: "Date…" }, row: { label: "Date" } },
    },
    {
      id: "move-to-project",
      label: "Move to project…",
      icon: FolderInput,
      key: { fixed: "B" },
      variants: { selection: { label: "Move…" }, row: { label: "Move" } },
    },
    { id: "detach", label: "Detach from parent", icon: Unlink },
    {
      id: "assign",
      label: "Assign to",
      icon: AtSign,
      key: { fixed: "Shift+2" },
      variants: { selection: { label: "Assign…" }, row: { label: "Assign" } },
    },
    {
      id: "tag",
      label: "Tag",
      icon: Hash,
      key: { fixed: "Shift+3" },
      variants: { selection: { label: "Tag…" } },
    },
    {
      id: "section",
      label: "Section",
      icon: Rows3,
      variants: { selection: { label: "Section…" } },
    },
    {
      id: "priority",
      label: "Priority",
      icon: SignalHigh,
      key: { fixed: "P" },
      variants: { selection: { label: "Priority…" } },
    },
    { id: "energy", label: "Energy", icon: Zap },
    {
      id: "waiting",
      label: "Waiting",
      icon: Hourglass,
      variants: { selection: { label: "Waiting on…" } },
    },
    { id: "team", label: "Team", icon: Users, variants: { selection: { label: "Team…" } } },
    { id: "copy-text", label: "Copy as text", icon: Type },
    {
      ...DELETE,
      // One task: ⌘⌫ (the List's key); several selected: ⌫ (TV-U12's bulk keys).
      key: { fixed: "Mod+Backspace" },
      variants: {
        selection: { key: { fixed: "Backspace" } },
        row: { key: { fixed: "Backspace" } },
      },
    },
    // The Inbox's triage row (inbox-triage.ts).
    { id: "accept", label: "Accept", icon: ThumbsUp, key: { fixed: "1" } },
    { id: "decline", label: "Decline", icon: ThumbsDown, key: { fixed: "2" } },
    { id: "mark-duplicate", label: "Duplicate", icon: CopyPlus, key: { fixed: "3" } },
    { id: "snooze", label: "Snooze", icon: Clock, key: { fixed: "H" } },
  ],
  project: [],
  note: [
    {
      id: "favorite",
      label: "Add to favorites",
      icon: Star,
      states: { on: "Remove from favorites" },
    },
    { id: "subpage", label: "New subpage", icon: FilePlus },
    { id: "duplicate", label: "Duplicate", icon: CopyPlus },
    { id: "move-to", label: "Move to…", icon: FolderInput },
    { id: "change-icon", label: "Change icon…", icon: Smile },
    { id: "export", label: "Export .md", icon: Download },
    { id: "export-tree", label: "Export with subpages (.zip)", icon: FolderTree },
    { id: "share", label: "Share…", icon: Users },
    { id: "publish", label: "Publish…", icon: Globe },
    {
      id: "full-width",
      label: "Full width",
      icon: MoveHorizontal,
      states: { on: "Reading width" },
    },
    { id: "archive", label: "Archive", icon: Archive },
    DELETE,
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
    {
      id: "private",
      label: "Make private",
      icon: Ban,
      key: { command: "calendar.private" },
      states: { on: "Make public" },
    },
    { id: "move-calendar", label: "Move to another calendar", icon: FolderInput },
    {
      id: "link",
      label: "Link a person, note or task",
      icon: Link2,
      key: { command: "calendar.link" },
    },
    { ...DELETE, key: { command: "calendar.delete", show: "Backspace" } },
    { id: "release-holds", label: "Release holds", icon: CalendarX },
  ],
  email: [
    { id: "done", label: "Done", icon: Archive, key: { command: "email.archive" } },
    { id: "snooze", label: "Snooze", icon: Clock, key: { command: "email.snooze" } },
    {
      id: "set-aside",
      label: "Set aside",
      icon: Inbox,
      key: { command: "email.set-aside" },
      // On the Set aside page the same key takes it back.
      states: { on: "Back to Inbox" },
    },
    {
      id: "make-task",
      label: "Make a task",
      icon: ListTodo,
      key: { command: "email.convert" },
      variants: { row: { label: "Make tasks" } },
    },
    { id: "reply", label: "Reply", icon: Reply, key: { command: "email.reply" } },
    { id: "move", label: "Move", icon: FolderInput, key: { command: "email.move" } },
    { id: "pin", label: "Pin", icon: Pin, key: { command: "email.pin" } },
    {
      id: "unread",
      label: "Mark unread / read",
      icon: Mail,
      key: { command: "email.unread" },
      variants: { row: { label: "Mark read or unread" } },
    },
    { ...DELETE, key: { command: "email.delete", show: "Backspace" } },
    { id: "spam", label: "Spam", icon: X },
  ],
  person: [
    { id: "start-conversation", label: "Start a conversation", icon: MessageSquare },
    { id: "share-vcard", label: "Share as vCard…", icon: Share2 },
    { ...DELETE, label: "Delete contact" },
  ],
  company: [
    { id: "start-conversation", label: "Start a conversation", icon: MessageSquare },
    { ...DELETE, label: "Delete company" },
  ],
  message: [
    { id: "customize-reactions", label: "Customize…", icon: SmilePlus },
    { id: "reply", label: "Reply", icon: Reply, key: { fixed: "R" } },
    { id: "reply-privately", label: "Reply privately", icon: MessageSquareLock },
    { id: "reply-to", label: "Reply to…", icon: CornerUpLeft },
    { id: "wrap-up", label: "Wrap up", icon: Check },
    {
      id: "make-task",
      label: "Make a task",
      icon: CheckSquare,
      key: { fixed: "T" },
      variants: { row: { label: "Task" } },
    },
    { id: "make-note", label: "Make a note", icon: FileText, variants: { row: { label: "Note" } } },
    {
      id: "decision",
      label: "Mark as decision",
      icon: Flag,
      key: { fixed: "Shift+D" },
      states: { on: "Unmark decision" },
    },
    { id: "remind", label: "Remind me…", icon: AlarmClock, key: { fixed: "H" } },
    {
      id: "pin",
      label: "Pin to conversation",
      icon: Pin,
      key: { fixed: "P" },
      states: { on: "Unpin" },
    },
    { id: "copy-text", label: "Copy text", icon: Copy },
    { id: "unread", label: "Mark unread", icon: Mail },
    {
      id: "move-to",
      label: "Move to…",
      icon: FolderInput,
      key: { fixed: "M" },
      variants: { row: { label: "Move" } },
    },
    { id: "forward", label: "Forward to…", icon: Forward },
    { id: "remove-preview", label: "Remove preview", icon: X },
    { id: "edit", label: "Edit", icon: Pencil, key: { fixed: "E" } },
    {
      ...DELETE,
      // One message's menu: ⌘⌫; several selected: ⌫.
      key: { fixed: "Mod+Backspace" },
      variants: { row: { key: { fixed: "Backspace" } } },
    },
  ],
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

/**
 * One action of a kind, common ones included, by id: what a module's menu asks for each of
 * its items. Throws on an id the kind doesn't have (item-actions.test.ts checks every
 * module's menu ids against the list).
 */
export function itemAction(kind: ItemKind, id: ItemActionId): ItemActionDef {
  const found =
    ITEM_ACTIONS[kind].find((a) => a.id === id) ?? COMMON_ACTIONS.find((a) => a.id === id);
  if (!found) throw new Error(`The action list has no "${id}" for ${kind}.`);
  return found;
}

/** Where and how a surface shows an action. */
export type ItemActionShow = {
  /** The surface, when it draws a variant (see `variants`). */
  on?: ItemActionSurface;
  /** The item's state, when the name follows it (see `states`). */
  state?: string | null;
};

/** The action's name there: its state's, else the surface's, else its own. */
export function itemActionName(action: ItemActionDef, show: ItemActionShow = {}): string {
  const byState = show.state ? action.states?.[show.state] : undefined;
  return byState ?? (show.on && action.variants?.[show.on]?.label) ?? action.label;
}

function keyOf(action: ItemActionDef, on?: ItemActionSurface): ItemActionKey | null {
  const variant = on ? action.variants?.[on] : undefined;
  if (variant && variant.key !== undefined) return variant.key;
  return action.key ?? null;
}

/**
 * The action's key there, as a binding: the person's own (`live`, the default) or the
 * table's default (for a surface that applies a preset itself, as Mail's `keyText` does).
 * Null when it has none there.
 */
export function itemActionBinding(
  action: ItemActionDef,
  isMac: boolean,
  opts: { on?: ItemActionSurface; live?: boolean } = {},
): HotkeyBinding | null {
  const key = keyOf(action, opts.on);
  if (!key) return null;
  if ("fixed" in key) return key.fixed;
  const def = opts.live === false ? HOTKEYS[key.command] : liveDef(key.command);
  const keys = keysFor(def, isMac);
  if (key.show && keys.includes(key.show)) return key.show;
  return keys[0] ?? null;
}

/** An action's key as the person has it now ("⌘↵", "H"), or null when it has none. */
export function itemActionKeyLabel(
  action: ItemActionDef,
  isMac: boolean,
  on?: ItemActionSurface,
): string | null {
  const binding = itemActionBinding(action, isMac, { on });
  return binding ? formatKey(binding, isMac) : null;
}

/** The table command behind an action's key there, or null (no key, or a fixed one). */
export function itemActionCommand(
  action: ItemActionDef,
  on?: ItemActionSurface,
): Exclude<CommandId, PositionalCommandId> | null {
  const key = keyOf(action, on);
  return key && "command" in key ? key.command : null;
}

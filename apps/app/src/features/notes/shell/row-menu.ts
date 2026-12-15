/**
 * The note row menu (specs/notes-refresh.md NR-2 §Sidebar): one list, drawn by
 * both the row's `⋯` and its right-click menu. Every note action lives here
 * (the top bar keeps only the breadcrumb, Mike 2026-10-24).
 * View-only members keep only what reads (favorite, export).
 */

import {
  Archive,
  Copy,
  Download,
  FilePlus,
  FolderInput,
  FolderTree,
  Globe,
  type LucideIcon,
  MoveHorizontal,
  Smile,
  Star,
  StarOff,
  Trash2,
  Users,
} from "lucide-react";

import { itemAction, type ItemActionId, itemActionName } from "../../../lib/actions/item-actions";
import type { SidebarSection } from "./drop-intent";

export type RowAction =
  | "favorite"
  | "unfavorite"
  | "subpage"
  | "duplicate"
  | "move"
  | "icon"
  | "export"
  | "export-tree"
  | "share"
  | "publish"
  | "full-width"
  | "archive"
  | "trash";

export type RowMenuItem =
  { action: RowAction; label: string; icon: LucideIcon; destructive?: boolean } | "separator";

/** Each row action's entry in the one action list, which names it (SN-11). */
export const ROW_MENU_ACTIONS: Readonly<Record<RowAction, ItemActionId>> = {
  favorite: "favorite",
  unfavorite: "favorite",
  subpage: "subpage",
  duplicate: "duplicate",
  move: "move-to",
  icon: "change-icon",
  export: "export",
  "export-tree": "export-tree",
  share: "share",
  publish: "publish",
  "full-width": "full-width",
  archive: "archive",
  trash: "delete",
};

/** A row action's name from the list, in the note's state ("on": favorited, full width). */
const named = (action: RowAction, state?: "on" | null) =>
  itemActionName(itemAction("note", ROW_MENU_ACTIONS[action]), { state });

export function rowMenuItems(opts: {
  canEdit: boolean;
  favorite: boolean;
  section?: SidebarSection;
  /** The note has sub-pages: offer them in one .zip too. */
  hasChildren?: boolean;
  /** The note is shown full width (the item turns it back to reading width). */
  fullWidth?: boolean;
  /** Someone to share with (a workspace of one has nobody: no Share…). */
  canShare?: boolean;
}): RowMenuItem[] {
  const fav: RowMenuItem = opts.favorite
    ? { action: "unfavorite", label: named("unfavorite", "on"), icon: StarOff }
    : { action: "favorite", label: named("favorite"), icon: Star };
  const exports: RowMenuItem[] = [
    { action: "export", label: named("export"), icon: Download },
    ...(opts.hasChildren
      ? [
          {
            action: "export-tree",
            label: named("export-tree"),
            icon: FolderTree,
          } as const,
        ]
      : []),
  ];
  if (!opts.canEdit) return [fav, ...exports];
  return [
    fav,
    { action: "subpage", label: named("subpage"), icon: FilePlus },
    { action: "duplicate", label: named("duplicate"), icon: Copy },
    { action: "move", label: named("move"), icon: FolderInput },
    { action: "icon", label: named("icon"), icon: Smile },
    ...exports,
    ...(opts.canShare === false
      ? []
      : [{ action: "share", label: named("share"), icon: Users } as const]),
    { action: "publish", label: named("publish"), icon: Globe },
    {
      action: "full-width",
      label: named("full-width", opts.fullWidth ? "on" : null),
      icon: MoveHorizontal,
    },
    "separator",
    { action: "archive", label: named("archive"), icon: Archive },
    { action: "trash", label: named("trash"), icon: Trash2, destructive: true },
  ];
}

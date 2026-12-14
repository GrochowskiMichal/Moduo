import type { ModulePermissions } from "../../features/workspaces/types";
import { type FlagKey, flagOn } from "../../lib/flags";
import type { ModuleNavItem } from "./app-chrome-types";

export function safeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export const baseModulesNavItems: ModuleNavItem[] = [
  { label: "Home", iconName: "home", href: "/" },
  { label: "Notes", iconName: "file-text", href: "/notes", module: "notes" },
  { label: "Tasks", iconName: "check-square", href: "/tasks", module: "tasks" },
  { label: "Calendar", iconName: "calendar", href: "/calendar", module: "calendar" },
  { label: "Email", iconName: "mail", href: "/email", module: "email" },
  { label: "Contacts", iconName: "contact", href: "/contacts", module: "contacts" },
  // Chat (specs/chat.md): always listed — Duo/Team/Founder workspaces get the
  // module, everyone else gets the locked explainer + upgrade path.
  { label: "Chat", iconName: "message-square", href: "/chat", module: "chat" },
];

/**
 * The top bar's module tabs this person sees, in order. PERM-1: each module tab
 * follows its own View permission. ⌘1–7 follow this list, and so do the
 * capture's type keys (tasks-v3 call 90b), so a number means the same module in
 * both places. SF-8: a tab with a `flag` shows only while it is on (`isOn`,
 * the live flag store by default; components pass `useFlags().on` so they
 * redraw when a flag changes). The unknown-route redirect bounces anything not
 * in this list, so a flagged-off module's URL redirects too.
 */
export function visibleModuleNavItems(
  perms: ModulePermissions,
  isOn: (key: FlagKey) => boolean = flagOn,
  items: readonly ModuleNavItem[] = baseModulesNavItems,
): ModuleNavItem[] {
  return items.filter((tab) => {
    if (tab.flag !== undefined && !isOn(tab.flag)) return false;
    if (tab.module === "notes") return perms.notes !== "none";
    if (tab.module === "tasks") return perms.tasks !== "none";
    if (tab.module === "calendar") return perms.calendar !== "none";
    if (tab.module === "contacts") return perms.contacts !== "none";
    if (tab.module === "chat") return perms.chat !== "none";
    return true;
  });
}

/**
 * The tabs in the person's module order (SN-13, AC41): Home first, then the modules in
 * `order`, then any module `order` doesn't name, in the list's own order. Ids `order` names
 * that aren't in `items` (not permitted here, flagged off) are skipped, so their place
 * comes back with them. Apply it after `visibleModuleNavItems`: the tabs, the ⌘ numbers,
 * the bar's tabs row and the keymap's Go to slots all read the result.
 */
export function orderModuleNavItems<T extends { module?: string }>(
  items: readonly T[],
  order: readonly string[],
): T[] {
  const home = items.filter((item) => !item.module);
  const modules = items.filter((item) => !!item.module);
  const rank = (item: T) => {
    const at = order.indexOf(item.module ?? "");
    return at >= 0 ? at : order.length + modules.indexOf(item);
  };
  return [...home, ...[...modules].sort((a, b) => rank(a) - rank(b))];
}

/**
 * The top bar's module list (SN-13): the tabs this person may see (permissions, flags,
 * Chat only once its tab shows), in their module order. The tabs, ⌘1–7, the keymap's Go to
 * slots, the ? sheet, the bar and the capture's type keys all read this one list.
 */
export function chromeModuleNavItems(
  perms: ModulePermissions,
  isOn: (key: FlagKey) => boolean,
  chatShows: boolean,
  order: readonly string[],
): ModuleNavItem[] {
  return orderModuleNavItems(
    visibleModuleNavItems(perms, isOn).filter((tab) => tab.module !== "chat" || chatShows),
    order,
  );
}

/**
 * The full order after a move in Settings (SN-13): `id` goes before `before` (or last when
 * `before` is null), inside the whole resolved order, so a module this workspace doesn't
 * show keeps its place for the next one. Moving to the bottom puts it after every module,
 * shown here or not.
 */
export function moveInModuleOrder(
  order: readonly string[],
  all: readonly string[],
  id: string,
  before: string | null,
): string[] {
  const full = orderModuleNavItems(
    all.map((module) => ({ module })),
    order,
  ).map((item) => item.module as string);
  const without = full.filter((m) => m !== id);
  const at = before === null ? without.length : without.indexOf(before);
  if (at < 0) return full;
  return [...without.slice(0, at), id, ...without.slice(at)];
}

/**
 * Whether a module's tab is behind a flag that is off (SF-8). Everything that
 * lists modules on its own (the capture's types, ⌘K's actions, chat's create
 * commands) asks this, so a flagged-off module disappears everywhere at once.
 */
export function moduleHiddenByFlag(
  module: string,
  isOn: (key: FlagKey) => boolean = flagOn,
  items: readonly ModuleNavItem[] = baseModulesNavItems,
): boolean {
  return items.some((tab) => tab.module === module && tab.flag !== undefined && !isOn(tab.flag));
}

// Routes that are intentionally reachable but NOT shown in the nav — kept wired
// for later work but hidden from the alpha. The app-chrome "bounce unknown
// routes home" guard must exempt these, or a direct visit gets redirected to the
// first nav tab. Empty today.
// Never list a flagged module here: its URL must redirect while the flag is off (SF-8).
export const hiddenReachableRoutes: readonly string[] = [];

export const rowStyle = { display: "flex", flexDirection: "row" as const, alignItems: "center" };
export const itemRowStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  alignItems: "center",
  columnGap: 8,
  minHeight: 32,
} as const;
export const itemNameWrapStyle = {
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  height: 28,
} as const;
export const itemActionsStyle = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  height: 28,
} as const;
export const iconButtonStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 28,
  height: 28,
} as const;
export const plusButtonStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 24,
  height: 24,
} as const;
export const deleteRevealBaseStyle = {
  overflow: "hidden",
  transition:
    "max-height 220ms ease, opacity 180ms ease, transform 180ms ease, margin-top 180ms ease",
} as const;

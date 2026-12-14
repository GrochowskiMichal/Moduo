// Search and New (specs/search-and-new.md §0, §1; SN-3): where the bar is, in plain data.
//
// The bar's module tabs are the top bar's modules in the same order, so a number means the
// same module inside the bar as it does outside it (⌘3 goes to Tasks; ⌘K ⌘3 searches Tasks).
// A hidden tab keeps its number and shows dimmed (AO-9); a module you can't use isn't
// listed, and its number goes to the next one, as the top bar's own numbers do.
// "Here" is one function over the address: ⌘K searches the module you're in (everything on
// Home) and ⌘N makes that module's main type (a task on Home, in your Inbox).

import type { PaletteChipKey } from "../../../lib/palette-search";
import type { ModuleNavItem } from "../app-chrome-types";

/** The bar's two verbs: Search (⌘K) and New (⌘N). */
export type BarVerb = "find" | "new";

/** A module the bar can scope to; "home" is everything in Search and your Inbox in New. */
export type BarModuleId = "home" | "notes" | "tasks" | "calendar" | "email" | "contacts" | "chat";

export type BarTab = {
  id: BarModuleId;
  /** 1 for Home, then the modules in tab order (⌘1–⌘7). */
  n: number;
  /** The module's name ("Tasks"). */
  label: string;
  /** Hidden from the top bar but still yours: listed dimmed, keeps its number (AO-9). */
  hidden: boolean;
};

const BAR_MODULES: readonly BarModuleId[] = [
  "home",
  "notes",
  "tasks",
  "calendar",
  "email",
  "contacts",
  "chat",
];

function isBarModule(id: string): id is BarModuleId {
  return (BAR_MODULES as readonly string[]).includes(id);
}

/**
 * The tabs row: the top bar's modules (`visibleModuleNavItems`, the list ⌘1–7 walk), in its
 * order, numbered from 1, with the ones you hid marked.
 */
export function barTabs(
  navItems: readonly ModuleNavItem[],
  hiddenModules: readonly string[],
): BarTab[] {
  const out: BarTab[] = [];
  for (const item of navItems) {
    const id = item.module ?? "home";
    if (!isBarModule(id)) continue;
    out.push({ id, n: out.length + 1, label: item.label, hidden: hiddenModules.includes(id) });
  }
  return out;
}

/** What each tab reads as in Search: Home is "Everywhere". */
export function findTabLabel(tab: BarTab): string {
  return tab.id === "home" ? "Everywhere" : tab.label;
}

/** Each module's main type in New, and its second (the same number again, SN-8). */
export const NEW_TYPES: Record<BarModuleId, { main: string; second?: string }> = {
  home: { main: "Inbox" },
  notes: { main: "Note" },
  tasks: { main: "Task", second: "Project" },
  calendar: { main: "Event", second: "Booking link" },
  email: { main: "Email" },
  contacts: { main: "Person", second: "Company" },
  chat: { main: "Message", second: "Channel" },
};

/** What each tab reads as in New: Home is your Inbox, a module its main type. */
export function newTabLabel(tab: BarTab): string {
  return NEW_TYPES[tab.id].main;
}

/** The module an address is in ("/tasks/…" is Tasks; "/" and anything else is Home). */
export function moduleOfPath(pathname: string): BarModuleId {
  const first = pathname.split("/").filter(Boolean)[0] ?? "";
  return isBarModule(first) ? first : "home";
}

export type BarHere = {
  /** What ⌘K searches: the module you're in, everything on Home. */
  findScope: BarModuleId;
  /** What ⌘N makes: the module's main type; on Home, a task in your Inbox. */
  newScope: BarModuleId;
};

/**
 * "Here" for both verbs (Assumption 9). A module the bar can't list (you can't use it, or
 * its flag is off) falls back to Home. A Home page about a client scopes both verbs to that
 * client once Home pages exist (H6 b); until then Home is everything.
 */
export function barHere(pathname: string, tabs: readonly BarTab[]): BarHere {
  const module = moduleOfPath(pathname);
  const listed = tabs.some((t) => t.id === module) ? module : "home";
  return { findScope: listed, newScope: listed };
}

/** The tab a number picks (⌘1–⌘7); null past the list. */
export function tabForNumber(tabs: readonly BarTab[], n: number): BarTab | null {
  return tabs.find((t) => t.n === n) ?? null;
}

/** "tasks" then Tab: the tab whose name (or "Everywhere") the line holds exactly. */
export function tabNamed(tabs: readonly BarTab[], text: string): BarTab | null {
  const want = text.trim().toLowerCase();
  if (!want) return null;
  return (
    tabs.find((t) => t.label.toLowerCase() === want || findTabLabel(t).toLowerCase() === want) ??
    null
  );
}

// ── Search's scope as the palette's search model reads it ───────────────────

const CHIP_OF: Record<BarModuleId, PaletteChipKey> = {
  home: "all",
  notes: "notes",
  tasks: "tasks",
  calendar: "events",
  email: "email",
  contacts: "contacts",
  chat: "chat",
};

/** The palette chip whose types a scope searches (Calendar's are Events). */
export function chipOfScope(scope: BarModuleId): PaletteChipKey {
  return CHIP_OF[scope];
}

/** The scope a palette chip stands for (`dispatchOpenPalette({ chip })` opens the bar there). */
export function scopeOfChip(chip: PaletteChipKey): BarModuleId {
  const hit = (Object.keys(CHIP_OF) as BarModuleId[]).find((m) => CHIP_OF[m] === chip);
  return hit ?? "home";
}

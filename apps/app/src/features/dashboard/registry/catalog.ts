// DB-5 — the pure widget catalog: metadata + gating predicates for every
// widget type. No React here, so the AC2/AC8 test imports this without pulling
// component code (and without the `@/lib` value-import trap under vitest).
//
// The 9 module widgets (tasks, notes, calendar, email, timetracking,
// recently-linked, activity, needs-attention, reconnect) ship their bodies in
// DB-5; the other 7 (clock, weather, pomodoro, countdown, quick-capture,
// habits, pinned) render a "coming soon" placeholder until DB-6/DB-7 attach
// their real components — but they still declare their catalog sizes here so
// resize + the future gallery are correct from day one.

import { pinnedNoteLink } from "@/features/notes/pinned";
import type { ModulePermission } from "@/features/workspaces/types";

import { isKnownKind, replaceKind } from "../engine/grid-engine";
import { type DashboardLayout, WIDGET_TYPES, type WidgetType } from "../engine/types";
import { progressLink } from "../project-progress-config";
import { viewModuleLink } from "../view-source";
import type {
  WidgetCaps,
  WidgetLink,
  WidgetMeta,
  WidgetPermissionModule,
  WidgetSize,
} from "./types";

/** Permission for each lane the workspace exposes (Contacts/Calendar ride tasks). */
export type LanePermissions = Record<WidgetPermissionModule, ModulePermission>;

export const WIDGET_CATALOG: Record<WidgetType, WidgetMeta> = {
  // HW-10: W09 Focus, the queue's next tasks (it replaced the Tasks widget).
  focus: {
    type: "focus",
    label: "Focus",
    moduleLabel: "Tasks",
    sizes: ["1x1", "2x1", "2x2", "4x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    drawsOwnTitle: true,
  },
  notes: {
    type: "notes",
    label: "Notes",
    moduleLabel: "Notes",
    sizes: ["2x2", "4x2", "4x4"],
    defaultSize: "4x2",
    defaultConfig: {},
    permissionModule: "notes",
    openRoute: "/notes",
    // HW-36: every saved tile opens as Recent notes (a 4×2 or 4×4 fits to 2×2 in place).
    replacedBy: "recent-notes",
  },
  // HW-36 (W33): Notes' recently touched notes with their first line, fitted by height.
  "recent-notes": {
    type: "recent-notes",
    label: "Recent notes",
    moduleLabel: "Notes",
    sizes: ["2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "notes",
    openRoute: "/notes",
    drawsOwnTitle: true,
  },
  calendar: {
    type: "calendar",
    label: "Today",
    moduleLabel: "Calendar",
    sizes: ["2x2", "4x2", "8x2"],
    defaultSize: "4x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/calendar",
    // HW-12: every saved tile opens as Today.
    replacedBy: "today",
  },
  // HW-51 (W03): the next seven days of your calendar, from now, by day, in
  // Today's rows. Its title opens Calendar. A new kind: it replaces nothing.
  agenda: {
    type: "agenda",
    label: "Agenda",
    moduleLabel: "Calendar",
    sizes: ["2x2", "4x4"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/calendar",
    drawsOwnTitle: true,
  },
  // HW-12 (W01): one day line of meetings, scheduled work and what's next.
  today: {
    type: "today",
    label: "Today",
    moduleLabel: "Calendar",
    sizes: ["2x2", "4x2", "8x2"],
    defaultSize: "4x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/calendar",
    drawsOwnTitle: true,
  },
  // TV-H1's time widget (your tracked task time this week).
  timetracking: {
    type: "timetracking",
    label: "Time",
    moduleLabel: "Tasks",
    sizes: ["2x2", "4x2", "4x4"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    // HW-43: every saved tile opens as Time, in place.
    replacedBy: "time",
  },
  // HW-43 (W11): your tracked time over the last 7 days (H76 a), by project
  // and day, from TV-D14's entries. It follows a page's scope.
  time: {
    type: "time",
    label: "Time",
    moduleLabel: "Tasks",
    sizes: ["1x1", "2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    drawsOwnTitle: true,
  },
  email: {
    type: "email",
    label: "Inbox",
    moduleLabel: "Email",
    sizes: ["4x2", "4x4"],
    defaultSize: "4x2",
    defaultConfig: {},
    isAvailable: (caps) => caps.hasEmail,
    openRoute: "/email",
    // HW-18: a saved email tile opens as Inbox, in place.
    replacedBy: "inbox",
  },
  // HW-18 (W49): Mail's own rows, Unread, Back today and Waiting for a reply.
  // No platform gate: on the web the tile says "Mail lives on your Mac".
  inbox: {
    type: "inbox",
    label: "Inbox",
    moduleLabel: "Mail",
    sizes: ["4x2", "4x4"],
    defaultSize: "4x2",
    defaultConfig: {},
    openRoute: "/email",
    drawsOwnTitle: true,
  },
  // HW-21 (W15): what waits on you, tasks and chat, oldest first. A new kind:
  // it replaces nothing. It reads Tasks and Chat, so no one module's access
  // gates the tile (each part shows only what the reader can see); the studio
  // files it under Tasks, whose title it opens.
  "on-my-plate": {
    type: "on-my-plate",
    label: "On my plate",
    moduleLabel: "Tasks",
    sizes: ["2x1", "2x2", "4x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    openRoute: "/tasks",
    drawsOwnTitle: true,
  },
  "recently-linked": {
    type: "recently-linked",
    label: "Recently linked",
    moduleLabel: "Tasks",
    sizes: ["2x2", "4x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    // HW-35 (H71 a): links are Activity's sentences now; a saved tile opens as
    // Activity in place, and a page that has both keeps one.
    replacedBy: "activity",
  },
  // HW-35 (W35): what happened, in Activity's own sentences, under its day,
  // newest first; recent links fold in. A saved 4×2 fits to 2×2 in place
  // (`fitAllowedSizes`). It has no module page: "N more" opens the bell.
  activity: {
    type: "activity",
    label: "Activity",
    moduleLabel: "Tasks",
    sizes: ["2x2", "4x4"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    drawsOwnTitle: true,
  },
  "needs-attention": {
    type: "needs-attention",
    label: "Needs attention",
    moduleLabel: "Contacts",
    sizes: ["2x2", "4x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/contacts",
    // HW-22: merged with Reconnect into People to reach (a page with both
    // keeps the first in reading order and frees the other's cells).
    replacedBy: "people-to-reach",
  },
  reconnect: {
    type: "reconnect",
    label: "Reconnect",
    moduleLabel: "Contacts",
    sizes: ["2x2", "4x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/contacts",
    replacedBy: "people-to-reach",
  },
  // HW-22 (W21): Needs attention and Reconnect in one list, the reason first.
  "people-to-reach": {
    type: "people-to-reach",
    label: "People to reach",
    moduleLabel: "Contacts",
    sizes: ["2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/contacts",
    drawsOwnTitle: true,
  },
  // ── Utility + new widgets — bodies land in DB-6/DB-7; sizes declared now. ──
  // HW-40: four faces (features/dashboard/faces). A saved 4×2 fits to 2×2.
  clock: {
    type: "clock",
    label: "Clock",
    sizes: ["1x1", "2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    drawsOwnTitle: true,
    face: true,
  },
  // HW-41: three faces (Number, Sky, Chart). A saved 2×2 or 4×2 fits to 2×1.
  weather: {
    type: "weather",
    label: "Weather",
    sizes: ["1x1", "2x1"],
    defaultSize: "2x1",
    defaultConfig: {},
    drawsOwnTitle: true,
    face: true,
  },
  pomodoro: {
    type: "pomodoro",
    label: "Pomodoro",
    sizes: ["2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    // HW-11: every saved tile opens as Focus timer.
    replacedBy: "focus-timer",
  },
  // HW-11 (W10): the shared Focus run's clock. No permission lane, as
  // Pomodoro had none: the run is the person's own.
  "focus-timer": {
    type: "focus-timer",
    label: "Focus timer",
    moduleLabel: "Focus",
    sizes: ["1x1", "2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    openRoute: "/tasks",
    openSearch: { place: "today" },
    drawsOwnTitle: true,
  },
  // HW-15 (W37): any saved list, drawn with its module's row. No permission
  // lane: the body reads its source's own (a Tasks list on a view-only Tasks
  // is read-only). The title goes to the source's module (`linkFor`).
  view: {
    type: "view",
    label: "View",
    sizes: ["2x1", "2x2", "4x2", "4x4"],
    defaultSize: "2x2",
    defaultConfig: {},
    linkFor: viewModuleLink,
    drawsOwnTitle: true,
  },
  // HW-14 (W05): the next due dates across projects, as days left. A new
  // kind: it replaces nothing.
  deadlines: {
    type: "deadlines",
    label: "Deadlines",
    moduleLabel: "Tasks",
    sizes: ["1x1", "2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    drawsOwnTitle: true,
  },
  // HW-13 (W02): the next meeting with its countdown and Join, else the next
  // task with Start. A new kind: it replaces nothing.
  "up-next": {
    type: "up-next",
    label: "Up next",
    moduleLabel: "Calendar",
    sizes: ["1x1", "2x1"],
    defaultSize: "2x1",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/calendar",
    drawsOwnTitle: true,
  },
  // HW-20 (W14): tasks and mail waiting on someone else, oldest first. A new
  // kind: it replaces nothing. Mail is desktop-only and left out on the web.
  "waiting-on": {
    type: "waiting-on",
    label: "Waiting on",
    moduleLabel: "Tasks",
    sizes: ["2x1", "2x2", "4x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    drawsOwnTitle: true,
  },
  // HW-16 (W53): what's still open at the end of the day across modules, each
  // with its one step; the button rolls your tasks to tomorrow. A new kind:
  // it replaces nothing.
  "close-day": {
    type: "close-day",
    label: "Close the day",
    moduleLabel: "Tasks",
    sizes: ["2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    drawsOwnTitle: true,
  },
  // HW-42 (W46): four faces (features/dashboard/faces). The kind stays; a saved
  // 2×2 fits to 2×1 in place.
  countdown: {
    type: "countdown",
    label: "Countdown",
    sizes: ["1x1", "2x1"],
    defaultSize: "2x1",
    defaultConfig: {},
    drawsOwnTitle: true,
    face: true,
  },
  // HW-45 (W31): a button under 200 px wide, else the field; no title row. The
  // kind stays; a saved 2×2 or 4×2 fits to 2×1 in place.
  "quick-capture": {
    type: "quick-capture",
    label: "Quick capture",
    moduleLabel: "Tasks",
    sizes: ["1x1", "2x1"],
    defaultSize: "2x1",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    drawsOwnTitle: true,
    titleless: true,
  },
  // HW-44 (W47): redraw only, at 2×1 and 2×2; a saved 4×2 or 4×4 fits to 2×2
  // in place. Personal and parked as a module, so no lane and no module to open.
  habits: {
    type: "habits",
    label: "Habits",
    sizes: ["2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    drawsOwnTitle: true,
  },
  // Chat's Catch up as CV-22 kept it under v1's "Conversations" type id.
  chat: {
    type: "chat",
    label: "Catch up",
    moduleLabel: "Chat",
    sizes: ["2x2", "4x2"],
    defaultSize: "4x2",
    defaultConfig: {},
    openRoute: "/chat",
    // HW-25: every saved tile opens as Catch up (W50), in place.
    replacedBy: "catch-up",
  },
  // HW-25 (W50): chat waiting for you, in Catch up's words, newest first.
  // Reading works on a paused plan, so it's always offered; with no access to
  // Chat the tile says so. The title and ⌘-click open Catch up.
  "catch-up": {
    type: "catch-up",
    label: "Catch up",
    moduleLabel: "Chat",
    sizes: ["2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    openRoute: "/chat",
    openSearch: { view: "catchup" },
    drawsOwnTitle: true,
  },
  pinned: {
    type: "pinned",
    label: "Pinned",
    sizes: ["2x2", "4x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    // HW-30: Pinned item is the Hub's smallest form; a saved tile opens as a
    // Hub in place, its pick (`config.pinned`) kept.
    replacedBy: "hub",
  },
  // HW-30 (W19): a client (or project, person) with its people, next meeting,
  // open tasks and latest; at 1×1 and 2×1 it's Pinned item. About the tile's
  // pick, else its page's scope (HW-6). Title and ⌘-click open what it's about.
  hub: {
    type: "hub",
    label: "Hub",
    moduleLabel: "Contacts",
    sizes: ["1x1", "2x1", "2x2", "4x2", "4x4"],
    defaultSize: "2x2",
    defaultConfig: {},
    // It reads the task store, like the other Contacts tiles.
    permissionModule: "tasks",
    openRoute: "/contacts",
    drawsOwnTitle: true,
  },
  // TV-H1 (decision 12, CH70) → HW-23 W28 Team now: one row per person, Chat's
  // "now" line beside Tasks' load. `teamId` narrows it to one team (none =
  // everyone). Keeps its kind (spec assumption 12), so saved tiles stay put.
  team: {
    type: "team",
    label: "Team now",
    moduleLabel: "Tasks",
    sizes: ["2x2", "4x2", "4x4"],
    defaultSize: "4x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    drawsOwnTitle: true,
  },
  // Soundspace: an ambient mix around your head. Its scene lives in the
  // widget's config; it's personal, so no permission lane. HW-44 (W12): 2×1
  // and 2×2, as drawn; a saved 4×2 or 4×4 fits to 2×2 in place.
  soundspace: {
    type: "soundspace",
    label: "Soundspace",
    sizes: ["2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    drawsOwnTitle: true,
  },
  // ANW-12 (specs/anw-v1.md AC18): agents at work, leases, approvals and
  // questions waiting for me. Offered and shown only while agents are on; a
  // placed tile keeps its cells while they're off (HW-5, AC12). HW-24 (W52):
  // 2×2 and 4×2, as drawn; a saved 4×4 fits to 4×2 in place. Its title and
  // "Open in Chat" go to Chat, where the agents' channel is.
  board: {
    type: "board",
    label: "Board",
    moduleLabel: "Chat",
    sizes: ["2x2", "4x2"],
    defaultSize: "4x2",
    defaultConfig: {},
    openRoute: "/chat",
    needsAgents: true,
    drawsOwnTitle: true,
  },
  // HW-47 (W51): the first Home's setup steps, each ticked by a real fact
  // (features/dashboard/getting-started.ts). No module and no route: a step
  // opens its own setup. It leaves Home once every step is done, or with ×.
  "getting-started": {
    type: "getting-started",
    label: "Getting started",
    sizes: ["2x1", "2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    drawsOwnTitle: true,
  },
  // HW-48 (W25): one project's open against done and what's due next, with
  // the time-against-done face. About the tile's pick, else its page's
  // project (HW-6). The title opens the project. A new kind: it replaces nothing.
  "project-progress": {
    type: "project-progress",
    label: "Project progress",
    moduleLabel: "Tasks",
    sizes: ["1x1", "2x1", "2x2"],
    defaultSize: "2x1",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    linkFor: progressLink,
    drawsOwnTitle: true,
  },
  // TV-H1: Upcoming's days (TV-U15), the ones with work in them. HW-50 (W48):
  // redrawn on the kit at the studio's 2×2, 4×2 and 4×4; its title opens
  // Tasks' Upcoming. It replaces nothing.
  upcoming: {
    type: "upcoming",
    label: "Upcoming",
    moduleLabel: "Tasks",
    sizes: ["2x2", "4x2", "4x4"],
    defaultSize: "4x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/tasks",
    openSearch: { place: "upcoming" },
    drawsOwnTitle: true,
  },
  // HW-53 (W32): one note's content, its checklists ticked from the tile.
  // About the tile's pick; the title and ⌘-click open the note. Replaces nothing.
  "pinned-note": {
    type: "pinned-note",
    label: "Pinned note",
    moduleLabel: "Notes",
    sizes: ["2x2", "4x4"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "notes",
    openRoute: "/notes",
    linkFor: pinnedNoteLink,
    drawsOwnTitle: true,
  },
  // HW-52 (W04): this month, Monday first, busy days marked with up to three
  // dots (H82 a). A day expands it with that day beside it; the title and
  // ⌘-click open Calendar there. A new kind: it replaces nothing.
  month: {
    type: "month",
    label: "Month",
    moduleLabel: "Calendar",
    sizes: ["2x2"],
    defaultSize: "2x2",
    defaultConfig: {},
    permissionModule: "tasks",
    openRoute: "/calendar",
    drawsOwnTitle: true,
  },
};

/** The widget types whose bodies exist in DB-5 (the rest are placeholders). */
export const SHIPPED_WIDGET_TYPES: readonly WidgetType[] = [
  "focus",
  "recent-notes",
  "today",
  "time",
  "inbox",
  "activity",
  "people-to-reach",
  "catch-up",
  "team",
  "upcoming",
];

/**
 * Successors whose own tiles merge with a replaced kind's on the same page
 * (HW-35, H71 a: a second Activity beside the first would repeat it). Every
 * other successor keeps both, the old tile becoming a second successor tile.
 */
const MERGES_EXISTING: ReadonlySet<WidgetType> = new Set<WidgetType>(["activity"]);

/**
 * Every saved tile of a replaced kind (`replacedBy`) becomes its successor, at
 * the nearest size the successor offers that fits in place (`replaceKind`).
 * Run on every load, after `sanitizeLayout`; the first save keeps it. The same
 * layout object comes back when no tile needed it.
 *
 * Kinds with the same successor merge in one pass (HW-22: Needs attention and
 * Reconnect → People to reach), so a page with one of each keeps one tile, the
 * first in reading order, and frees the other's cells. For a successor in
 * `MERGES_EXISTING` its own tiles on that page merge too, kept first: a page
 * with Activity and Recently linked keeps its Activity tile.
 */
export function retireReplacedKinds(layout: DashboardLayout): DashboardLayout {
  const bySuccessor = new Map<WidgetType, WidgetType[]>();
  for (const type of WIDGET_TYPES) {
    const next = WIDGET_CATALOG[type].replacedBy;
    if (next) bySuccessor.set(next, [...(bySuccessor.get(next) ?? []), type]);
  }
  let out = layout;
  for (const [next, from] of bySuccessor) {
    out = replaceKind(out, from, next, WIDGET_CATALOG[next].sizes, {
      mergeExisting: MERGES_EXISTING.has(next),
    });
  }
  return out;
}

export function widgetMeta(type: WidgetType): WidgetMeta {
  return WIDGET_CATALOG[type];
}

/** Where a tile's title, ⌘-click and "Open in …" go: its own link, else the kind's route. */
export function widgetLink(meta: WidgetMeta, config: Record<string, unknown>): WidgetLink | null {
  const own = meta.linkFor?.(config);
  if (own) return own;
  if (!meta.openRoute) return null;
  return { route: meta.openRoute, search: meta.openSearch, module: meta.moduleLabel ?? meta.label };
}

export function widgetLabel(type: WidgetType): string {
  return WIDGET_CATALOG[type].label;
}

export function allowedSizesFor(type: WidgetType): readonly WidgetSize[] {
  return WIDGET_CATALOG[type].sizes;
}

export function defaultSizeFor(type: WidgetType): WidgetSize {
  return WIDGET_CATALOG[type].defaultSize;
}

export function defaultConfigFor(type: WidgetType): Record<string, unknown> {
  return { ...WIDGET_CATALOG[type].defaultConfig };
}

/** Platform gate — is this type usable on the current runtime? (email/time-tracking). */
export function isTypeAvailable(type: WidgetType, caps: WidgetCaps): boolean {
  const meta = WIDGET_CATALOG[type];
  if (meta.needsAgents && caps.anw !== true) return false;
  return meta.isAvailable ? meta.isAvailable(caps) : true;
}

/**
 * Whether a placed tile of this kind shows on Home (AC12): one that needs
 * agents shows only while they're on; the tile and its cells stay either
 * way. A kind this client doesn't know is shown (as its quiet tile).
 */
export function shownOnHome(kind: string, agentsOn: boolean): boolean {
  if (!isKnownKind(kind)) return true;
  return agentsOn || WIDGET_CATALOG[kind].needsAgents !== true;
}

/** Resolve the effective write permission for a widget type given the lane map. */
export function permissionFor(type: WidgetType, lanes: LanePermissions): ModulePermission {
  const meta = WIDGET_CATALOG[type];
  if (!meta.permissionModule) return "edit"; // utility/local widgets are always writable
  return lanes[meta.permissionModule];
}

/**
 * The types offered in the Add-widget gallery (DB-8): platform-available AND not
 * permission-"none" (a locked module hides its widgets from the gallery, though
 * an existing instance stays in the layout — edge case in the spec). AC8.
 */
export function galleryTypes(lanes: LanePermissions, caps: WidgetCaps): WidgetType[] {
  return WIDGET_TYPES.filter((type) => {
    if (WIDGET_CATALOG[type].replacedBy) return false;
    if (!isTypeAvailable(type, caps)) return false;
    if (permissionFor(type, lanes) === "none") return false;
    return true;
  });
}

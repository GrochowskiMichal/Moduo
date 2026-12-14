// Day-to-day behaviour preferences (DF-19f). ONE synced domain holds every group:
// default landing view, startup/behaviour, and sounds & motion. (Per-type
// notification toggles join this domain later once DF-9 lands — no migration
// needed, the cloud payload is opaque jsonb.)
//
// Two-layer persistence, mirroring appearance / focus:
//   1. In-app + cross-tab: the canonical value lives in a module-level store read
//      via useSyncExternalStore, so every usePreferences() instance shares it and
//      a `storage` listener folds in writes from other tabs. Imperative readers
//      (the boot landing redirect, the focus-chime sound gate, motion at boot)
//      read the same store synchronously.
//   2. Cross-device: the value round-trips to Supabase `user_preferences.preferences`
//      via prefs-sync.ts (owner-aware last-write-wins), with the localStorage mirror
//      as the instant first-paint + offline cache.
//
// Only `motion` has a DOM surface (the `data-motion` attribute, layered over the OS
// prefers-reduced-motion — see tokens.css); the rest are read by their consumers.

import {
  type MadeFor,
  normalizeMadeFor,
  normalizeTasksRole,
  type TasksRole,
} from "@contracts/vocabularies";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { z } from "zod";

import { EMPTY_KEYMAP, type KeymapPrefs, sanitizeKeymap } from "./keymap/bindings";
import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from "./notification-prefs";
import { getSyncMeta, isDomainReconciled, subscribeReconciled, useDomainSync } from "./prefs-sync";
import { newerVersion } from "./versions";

export type LandingView = "home" | "tasks" | "calendar" | "notes" | "contacts" | "email" | "last";

/** Motion policy layered over the OS `prefers-reduced-motion` (see tokens.css):
 *  `system` follows the OS, `reduced` forces movement off, `full` forces it on. */
export type MotionPref = "system" | "reduced" | "full";

export {
  DEFAULT_NOTIFICATION_PREFS,
  isNotificationEnabled,
  type NotificationPrefs,
  type NotificationType,
  notificationTypeForOp,
} from "./notification-prefs";

/** The module tabs a person can hide from the top bar (AO-9, call 29a). Home
 *  has no entry: it can't be hidden. A hidden module keeps its route, its ⌘
 *  number, search, links and capture; only its tab leaves the bar. */
export const HIDEABLE_MODULES = [
  "notes",
  "tasks",
  "calendar",
  "email",
  "contacts",
  "chat",
] as const;
export type HideableModule = (typeof HIDEABLE_MODULES)[number];

/** The modules with a first-visit modal slot (AO-10, call 31a): every tab
 *  but Home. Which of them has content is features/first-visit/registry. */
export const FIRST_VISIT_MODULES = HIDEABLE_MODULES;
export type FirstVisitModule = HideableModule;

/** The Tasks sidebar rows Customize sidebar can hide (REPLAN 29a; the Inbox
 *  always shows). */
export const TASKS_SIDEBAR_HIDEABLE = ["focus", "upcoming", "mine", "all"] as const;
export type TasksSidebarHideable = (typeof TASKS_SIDEBAR_HIDEABLE)[number];

/** A person's Tasks sidebar (TV-U6): the rows they hid, what they pinned in
 *  each workspace (project ids, in pin order; REPLAN 29b), and their own
 *  order of each workspace's projects (project ids, as they dragged them;
 *  MOD-38: one person's order, never anyone else's). */
export interface TasksSidebarPrefs {
  hidden: TasksSidebarHideable[];
  pinned: Record<string, string[]>;
  projectOrder: Record<string, string[]>;
}

/**
 * One snoozed Inbox task (TV-U15, the triage key H): hidden until `until`
 * (a day, "2026-10-20"), or until its comments move past `stamp` (the
 * task's comment stamp when it was snoozed).
 */
export interface TasksInboxSnooze {
  until: string;
  stamp: string | null;
}

/** A person's Inbox triage state (TV-U15): what they snoozed, per workspace and task. */
export interface TasksInboxPrefs {
  snoozed: Record<string, Record<string, TasksInboxSnooze>>;
}

/**
 * Onboarding (TV-U17, AO-5): the person's answers to "Who's it for?" and
 * "What will you run in Moduo?", and whether they've seen Tasks' welcome.
 * Once per person, so it lives here and follows them to every device.
 */
export interface TasksOnboardingPrefs {
  /** Who it's for (O2): just me, two of us, a team; null until answered (joiners never are). */
  madeFor: MadeFor | null;
  /** The role they picked (O3); null until answered, or for "Something else". */
  role: TasksRole | null;
  /** When the role question was answered or skipped (it's asked once). */
  roleAt: string | null;
  /** When Tasks' welcome first showed (it opens by itself only once). */
  welcomeSeenAt: string | null;
  /** Workspaces their teaching tasks and starter went into, with when. */
  seeded: Record<string, string>;
  /** Workspaces their role's saved views went into, with when (TV-U8). */
  viewsSeeded: Record<string, string>;
}

/**
 * What a person folded in one List or Board (TV-U8, following them to every
 * device): each group's or column's fold choice, and when it last changed.
 * Keyed `<workspace>:<place>:<group by>` (a Board: `<workspace>:<place>:board:<group by>`).
 */
export interface TasksFoldEntry {
  at: string;
  folds: Record<string, boolean>;
}

export interface Preferences {
  /** Which surface opens on launch. `last` = the last visited module route. */
  landingView: LandingView;
  /** Reopen the workspace you last had selected (vs. defaulting to the first). */
  reopenLastWorkspace: boolean;
  /** Master switch for app sound effects (today: the Focus interval chime). */
  soundEnabled: boolean;
  /** Chat's one soft sound for direct messages and `@you` (CV-6b, CH34): off by default. */
  chatSound: boolean;
  /** Reduce-motion override, layered on the OS setting. */
  motion: MotionPref;
  /** Per-type notification mutes (read-side filter over the bell feed). */
  notifications: NotificationPrefs;
  /**
   * Chat (CV-21, §11): per API key of yours, whether a reply to a post made
   * through it reaches you (key id → on; on when absent). The server reads it
   * at `user_preferences.preferences.chatKeyReplies.<key id>`.
   */
  chatKeyReplies: Record<string, boolean>;
  /** Desktop-only: confirm before quitting. Both quit gestures (⌘Q via a custom Quit
   *  menu item, and window close via `CloseRequested`) are intercepted natively in Rust,
   *  which reads this value from `AppState` — mirrored there by the `set_confirm_before_quit`
   *  command. See src/lib/confirm-before-quit.ts + src-tauri/src/lib.rs. */
  confirmBeforeQuit: boolean;
  /** Desktop-only: closing the window keeps Moduo running in the menu bar, so
   *  reminders still arrive (TV-D12, REPLAN 73; on by default). Mirrored into Rust
   *  by `set_keep_in_menu_bar` (src/lib/keep-in-menu-bar.ts). */
  keepInMenuBar: boolean;
  /** The Tasks sidebar's Customize and Pin choices (TV-U6), following the person. */
  tasksSidebar: TasksSidebarPrefs;
  /** Snoozed Inbox tasks (TV-U15), following the person. */
  tasksInbox: TasksInboxPrefs;
  /** The role question and Tasks' welcome (TV-U17), following the person. */
  tasksOnboarding: TasksOnboardingPrefs;
  /** Folded groups and columns in each List and Board (TV-U8), following the person. */
  tasksFolds: Record<string, TasksFoldEntry>;
  /** Module tabs this person hid from the top bar (AO-9), following them to
   *  every device. Every tab shows at the start. Like every plain toggle here
   *  it syncs last-write-wins with the whole blob: a device that hasn't read
   *  the cloud since the hide can bring the tab back with its next unrelated
   *  write (only onboarding, folds, first visits and lastSeenVersion merge forward). */
  hiddenModules: HideableModule[];
  /** The order of the module tabs after Home (SN-13, AC41), following the person. Only
   *  what they set: a module missing here (new, or never moved) comes after the listed
   *  ones, in the default order; `orderModuleNavItems` resolves it. A hidden tab keeps its
   *  place (AO-9). Syncs last-write-wins with the whole blob, like `hiddenModules`; an
   *  older build that doesn't know the field drops it on its next write, as with any new
   *  field. */
  moduleOrder: HideableModule[];
  /** When each module's first-visit modal was seen (AO-10, call 31a): once
   *  per person per module, following them to every device. Tasks' entry
   *  also reads the older `tasksOnboarding.welcomeSeenAt`. Merges forward. */
  firstVisit: Partial<Record<FirstVisitModule, string>>;
  /** The newest app version this person has been told about (What's new, REL-4).
   *  Only moves forward, so the "Updated to X" toast shows once per version. */
  lastSeenVersion: string | null;
  /** The keyboard preset (MV4-12b, specs/mail-v4.md §14): "moduo", "superhuman",
   *  "spark" or "apple"; lib/hotkeys/presets.ts reads it (anything else is Moduo). */
  keyPreset: string;
  /** The person's own keys (SN-2, specs/search-and-new.md Assumption 2): only what they
   *  changed, by command id; lib/keymap/layers.ts lays them over the preset. */
  keymap: KeymapPrefs;
  /** "Show keyboard hints" (SN-2, Assumption 5): keys in the bar's hint line, menus and
   *  tooltips, and Mail's hints. On by default. */
  keyHints: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  landingView: "home",
  reopenLastWorkspace: true,
  soundEnabled: true,
  chatSound: false,
  motion: "system",
  notifications: { ...DEFAULT_NOTIFICATION_PREFS },
  chatKeyReplies: {},
  confirmBeforeQuit: false,
  keepInMenuBar: true,
  tasksSidebar: { hidden: [], pinned: {}, projectOrder: {} },
  tasksInbox: { snoozed: {} },
  tasksOnboarding: {
    madeFor: null,
    role: null,
    roleAt: null,
    welcomeSeenAt: null,
    seeded: {},
    viewsSeeded: {},
  },
  tasksFolds: {},
  hiddenModules: [],
  moduleOrder: [],
  firstVisit: {},
  lastSeenVersion: null,
  keyPreset: "moduo",
  keymap: EMPTY_KEYMAP,
  keyHints: true,
};

const LOCAL_STORAGE_KEY = "moduo.preferences";
const LAST_ROUTE_KEY = "moduo.lastRoute";

const LANDING_VIEWS = ["home", "tasks", "calendar", "notes", "contacts", "email", "last"] as const;
const MOTION_PREFS = ["system", "reduced", "full"] as const;

const notificationPrefsSchema = z
  .preprocess(
    (raw) => {
      // `unblocked` became `waiting` (TV-D12): carry a saved choice over.
      if (raw && typeof raw === "object" && !("waiting" in raw) && "unblocked" in raw) {
        return {
          ...(raw as Record<string, unknown>),
          waiting: (raw as { unblocked: unknown }).unblocked,
        };
      }
      return raw;
    },
    z.object({
      mention: z.boolean().catch(true),
      assigned: z.boolean().catch(true),
      comments: z.boolean().catch(true),
      completed: z.boolean().catch(true),
      dueFollowUp: z.boolean().catch(true),
      waiting: z.boolean().catch(true),
      teams: z.boolean().catch(true),
      agents: z.boolean().catch(true),
      overdueTasks: z.boolean().catch(false),
      storage: z.boolean().catch(true),
      bookings: z.boolean().catch(true),
      chatDirect: z.boolean().catch(true),
      chatMentions: z.boolean().catch(true),
      chatAnnouncements: z.boolean().catch(true),
      chatEvery: z.boolean().catch(true),
    }),
  )
  .catch({ ...DEFAULT_NOTIFICATION_PREFS });
/** Workspace → distinct non-empty ids, in their order; a bad entry drops alone. */
const idListsByWorkspace = (max: number) =>
  z
    .record(z.string(), z.unknown())
    .catch({})
    .transform((byWs) => {
      const out: Record<string, string[]> = {};
      for (const [ws, ids] of Object.entries(byWs)) {
        if (!Array.isArray(ids)) continue;
        const clean = [
          ...new Set(ids.filter((id): id is string => typeof id === "string" && id !== "")),
        ].slice(0, max);
        if (clean.length > 0) out[ws] = clean;
      }
      return out;
    });
// A bad entry drops alone; a workspace keeps at most 50 pins and the order
// of 500 projects (MOD-38).
const tasksSidebarSchema = z
  .object({
    hidden: z
      .array(z.unknown())
      .catch([])
      .transform((list) => [
        ...new Set(
          list.filter((v): v is TasksSidebarHideable =>
            (TASKS_SIDEBAR_HIDEABLE as readonly unknown[]).includes(v),
          ),
        ),
      ]),
    pinned: idListsByWorkspace(50),
    projectOrder: idListsByWorkspace(500),
  })
  .catch({ hidden: [], pinned: {}, projectOrder: {} });
// A bad entry drops alone; a workspace keeps at most 500 snoozed tasks.
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const tasksInboxSchema = z
  .object({
    snoozed: z
      .record(z.string(), z.unknown())
      .catch({})
      .transform((byWs) => {
        const out: Record<string, Record<string, TasksInboxSnooze>> = {};
        for (const [ws, entries] of Object.entries(byWs)) {
          if (!entries || typeof entries !== "object" || Array.isArray(entries)) continue;
          const clean: Record<string, TasksInboxSnooze> = {};
          for (const [taskId, raw] of Object.entries(entries).slice(0, 500)) {
            const entry = raw as Partial<TasksInboxSnooze> | null;
            if (!taskId || !entry || typeof entry.until !== "string" || !DAY_KEY.test(entry.until))
              continue;
            clean[taskId] = {
              until: entry.until,
              stamp: typeof entry.stamp === "string" ? entry.stamp : null,
            };
          }
          if (Object.keys(clean).length > 0) out[ws] = clean;
        }
        return out;
      }),
  })
  .catch({ snoozed: {} });
// A stamp is any parseable moment; a bad one reads as "not yet".
const stampSchema = z
  .unknown()
  .transform((v) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null));
const NO_ONBOARDING: TasksOnboardingPrefs = {
  madeFor: null,
  role: null,
  roleAt: null,
  welcomeSeenAt: null,
  seeded: {},
  viewsSeeded: {},
};
// Workspace → when; a bad entry drops alone, at most 200 workspaces.
const workspaceStampsSchema = z
  .record(z.string(), z.unknown())
  .catch({})
  .transform((byWs) => {
    const out: Record<string, string> = {};
    for (const [ws, at] of Object.entries(byWs).slice(0, 200)) {
      if (ws && typeof at === "string" && Number.isFinite(Date.parse(at))) out[ws] = at;
    }
    return out;
  });
const tasksOnboardingSchema = z
  .object({
    madeFor: z.unknown().transform(normalizeMadeFor),
    role: z.unknown().transform(normalizeTasksRole),
    roleAt: stampSchema,
    welcomeSeenAt: stampSchema,
    seeded: workspaceStampsSchema,
    viewsSeeded: workspaceStampsSchema,
  })
  .catch({ ...NO_ONBOARDING });
/** At most this many Lists and Boards keep their folds (the newest win). */
export const TASKS_FOLDS_KEEP = 300;
/** And at most this many folds each. */
const TASKS_FOLDS_PER_VIEW = 200;
// A bad entry drops alone; the newest views are kept.
const tasksFoldsSchema = z
  .record(z.string(), z.unknown())
  .catch({})
  .transform((byKey) => {
    const entries: [string, TasksFoldEntry][] = [];
    for (const [key, raw] of Object.entries(byKey)) {
      const entry = raw as Partial<TasksFoldEntry> | null;
      if (!key || key.length > 200 || !entry || typeof entry !== "object") continue;
      if (typeof entry.at !== "string" || !Number.isFinite(Date.parse(entry.at))) continue;
      const raws = entry.folds;
      if (!raws || typeof raws !== "object" || Array.isArray(raws)) continue;
      const folds: Record<string, boolean> = {};
      // The newest folds are the last written: keep those.
      for (const [id, v] of Object.entries(raws).slice(-TASKS_FOLDS_PER_VIEW)) {
        if (id && id.length <= 200 && typeof v === "boolean") folds[id] = v;
      }
      entries.push([key, { at: entry.at, folds }]);
    }
    entries.sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at));
    return Object.fromEntries(entries.slice(0, TASKS_FOLDS_KEEP));
  });
// Known module ids only, once each; anything else (Home, a retired module) drops.
// The module order (SN-13) is cleaned the same way, keeping its order.
const hiddenModulesSchema = z
  .array(z.unknown())
  .catch([])
  .transform((list) => [
    ...new Set(
      list.filter((v): v is HideableModule => (HIDEABLE_MODULES as readonly unknown[]).includes(v)),
    ),
  ]);
// Module → when its first-visit modal was seen; known modules and real stamps only.
const firstVisitSchema = z
  .record(z.string(), z.unknown())
  .catch({})
  .transform((byModule) => {
    const out: Partial<Record<FirstVisitModule, string>> = {};
    for (const [module, at] of Object.entries(byModule)) {
      if (!(FIRST_VISIT_MODULES as readonly string[]).includes(module)) continue;
      if (typeof at === "string" && Number.isFinite(Date.parse(at))) {
        out[module as FirstVisitModule] = at;
      }
    }
    return out;
  });
// Key id → on. A bad entry drops alone; at most 100 keys.
const KEY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const chatKeyRepliesSchema = z
  .record(z.string(), z.unknown())
  .catch({})
  .transform((byKey) =>
    Object.fromEntries(
      Object.entries(byKey)
        .filter((e): e is [string, boolean] => KEY_ID.test(e[0]) && typeof e[1] === "boolean")
        .slice(0, 100),
    ),
  );
const preferencesSchema = z.object({
  landingView: z.enum(LANDING_VIEWS).catch(DEFAULT_PREFERENCES.landingView),
  reopenLastWorkspace: z.boolean().catch(DEFAULT_PREFERENCES.reopenLastWorkspace),
  soundEnabled: z.boolean().catch(DEFAULT_PREFERENCES.soundEnabled),
  chatSound: z.boolean().catch(DEFAULT_PREFERENCES.chatSound),
  motion: z.enum(MOTION_PREFS).catch(DEFAULT_PREFERENCES.motion),
  notifications: notificationPrefsSchema,
  chatKeyReplies: chatKeyRepliesSchema,
  confirmBeforeQuit: z.boolean().catch(DEFAULT_PREFERENCES.confirmBeforeQuit),
  keepInMenuBar: z.boolean().catch(DEFAULT_PREFERENCES.keepInMenuBar),
  tasksSidebar: tasksSidebarSchema,
  tasksInbox: tasksInboxSchema,
  tasksOnboarding: tasksOnboardingSchema,
  tasksFolds: tasksFoldsSchema,
  hiddenModules: hiddenModulesSchema,
  moduleOrder: hiddenModulesSchema,
  firstVisit: firstVisitSchema,
  lastSeenVersion: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .nullable()
    .catch(DEFAULT_PREFERENCES.lastSeenVersion),
  keyPreset: z.string().max(16).catch("moduo"),
  // Cleaned entry by entry: one bad key never empties the rest, unknown ids stay.
  keymap: z.unknown().optional().transform(sanitizeKeymap),
  keyHints: z.boolean().catch(DEFAULT_PREFERENCES.keyHints),
});

export function sanitizeNotificationPrefs(raw: unknown): NotificationPrefs {
  return notificationPrefsSchema.parse(raw && typeof raw === "object" ? raw : {});
}

export function sanitizePreferences(raw: unknown): Preferences {
  return preferencesSchema.parse(raw && typeof raw === "object" ? raw : {});
}

/**
 * Onboarding only moves forward (TV-U17). Preferences sync as one blob, last
 * write wins, so another device that hadn't heard yet can push a copy where
 * the welcome was never seen or the role never asked. Taking the cloud's
 * value must not undo either on a device that already knows: a "seen" or an
 * answer stays, and seeded workspaces add up. Only ever for the same person.
 */
export function mergeOnboardingForward(
  local: TasksOnboardingPrefs,
  cloud: TasksOnboardingPrefs,
): TasksOnboardingPrefs {
  const answered = cloud.roleAt ? cloud : local.roleAt ? local : cloud;
  return {
    // Who it's for is answered once (O2); a copy without it never clears it.
    madeFor: cloud.madeFor ?? local.madeFor,
    role: answered.role,
    roleAt: answered.roleAt,
    welcomeSeenAt: cloud.welcomeSeenAt ?? local.welcomeSeenAt,
    seeded: { ...local.seeded, ...cloud.seeded },
    viewsSeeded: { ...local.viewsSeeded, ...cloud.viewsSeeded },
  };
}

/**
 * First visits only move forward (AO-10): a module seen on any device stays
 * seen, so a device that hadn't heard yet can't bring a modal back with its
 * next write. The first stamp wins.
 */
export function mergeFirstVisitForward(
  local: Partial<Record<FirstVisitModule, string>>,
  cloud: Partial<Record<FirstVisitModule, string>>,
): Partial<Record<FirstVisitModule, string>> {
  const out = { ...local };
  for (const module of FIRST_VISIT_MODULES) {
    const at = cloud[module];
    if (!at) continue;
    const mine = out[module];
    out[module] = mine && Date.parse(mine) <= Date.parse(at) ? mine : at;
  }
  return out;
}

/**
 * Folds from the cloud and this device (TV-U8): each List's or Board's
 * newest entry wins, so a device with an older copy of the preferences
 * never folds back what another device changed since.
 */
export function mergeFoldsForward(
  local: Record<string, TasksFoldEntry>,
  cloud: Record<string, TasksFoldEntry>,
): Record<string, TasksFoldEntry> {
  const out: Record<string, TasksFoldEntry> = { ...cloud };
  for (const [key, entry] of Object.entries(local)) {
    const other = out[key];
    if (!other || Date.parse(entry.at) > Date.parse(other.at)) out[key] = entry;
  }
  return tasksFoldsSchema.parse(out);
}

/** Top-level module routes the app can land on (and remember as "last used").
 *  Utility routes (/settings, /onboarding…) are intentionally
 *  excluded — landing on them would be surprising. */
const LANDABLE_ROUTES: ReadonlyArray<string> = [
  "/",
  "/tasks",
  "/calendar",
  "/notes",
  "/contacts",
  "/email",
];

/** landingView (excluding home/last) → its route. */
const VIEW_ROUTES: Record<Exclude<LandingView, "home" | "last">, string> = {
  tasks: "/tasks",
  calendar: "/calendar",
  notes: "/notes",
  contacts: "/contacts",
  email: "/email",
};

export function isLandableRoute(pathname: string): boolean {
  return LANDABLE_ROUTES.includes(pathname);
}

// ── Sanitize / read / mirror ──────────────────────────────────────────────────

export function readLocalPreferences(): Preferences {
  if (typeof localStorage === "undefined") return { ...DEFAULT_PREFERENCES };
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

function writeLocalMirror(prefs: Preferences): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* quota exceeded or storage disabled — non-fatal */
  }
}

// ── Motion (the only DOM-applied field) ───────────────────────────────────────

/** Apply the motion override to <html> as `data-motion`. tokens.css reads it to
 *  layer over the OS `prefers-reduced-motion`. Called at boot (main.tsx) and on
 *  every change (local edit or cloud win). */
export function applyMotion(motion: MotionPref): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-motion", motion);
}

// ── Landing view resolution (pure) ────────────────────────────────────────────

/**
 * The route to redirect to on launch for a given landing preference, or `null`
 * to stay on Home ("/"). Pure — the one-shot/guard wiring lives in
 * `consumeLandingRedirect`.
 *
 *  - `home`  → null (Home is "/").
 *  - `last`  → the remembered route if it's a real, non-home module route, else null.
 *  - module  → that module's route.
 */
export function resolveLandingRoute(
  landingView: LandingView,
  lastRoute: string | null,
): string | null {
  if (landingView === "home") return null;
  if (landingView === "last") {
    return lastRoute && LANDABLE_ROUTES.includes(lastRoute) && lastRoute !== "/" ? lastRoute : null;
  }
  const target = VIEW_ROUTES[landingView];
  return target ?? null;
}

/** Remember the current top-level route so `landingView: "last"` can restore it.
 *  Only the landable module routes are stored; utility routes are ignored. */
export function writeLastRoute(pathname: string): void {
  if (typeof localStorage === "undefined") return;
  if (!LANDABLE_ROUTES.includes(pathname)) return;
  try {
    localStorage.setItem(LAST_ROUTE_KEY, pathname);
  } catch {
    /* non-fatal */
  }
}

export function readLastRoute(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const v = localStorage.getItem(LAST_ROUTE_KEY);
    return v && LANDABLE_ROUTES.includes(v) ? v : null;
  } catch {
    return null;
  }
}

// A persisted Supabase auth session lives under `sb-<project-ref>-auth-token` (the
// default storage key — the client is created with no custom storageKey). We sniff
// it synchronously so the boot redirect only fires for a signed-in launch. Failure
// modes are both benign: a false negative just skips the redirect this launch (user
// sees Home); a false positive redirects then the app-gate bounces to /auth.
function hasPersistedAuthSession(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("sb-") && k.endsWith("-auth-token")) {
        const v = localStorage.getItem(k);
        if (v && v !== "null" && v !== "undefined") return true;
      }
    }
  } catch {
    /* ignore */
  }
  return false;
}

// One-shot per app load: the landing preference applies once, on the first
// authenticated arrival at "/". Subsequent in-app navigations to Home are user
// intent and must never redirect. Not consumed until a session is present, so a
// signed-out first visit (redirected to /auth) doesn't burn the shot before login.
let landingConsumed = false;

/** Reset the one-shot — test-only seam. */
export function resetLandingRedirectForTest(): void {
  landingConsumed = false;
}

/**
 * Resolve the boot landing redirect for the current location, consuming the
 * one-shot. Returns a route to redirect to, or null to stay put. Explicit
 * deep-links win: any query string at "/" (e.g. `?section=…`) is treated as
 * intentional and skips the redirect; non-"/" paths are never touched here.
 */
export function consumeLandingRedirect(pathname: string, searchStr: string): string | null {
  if (landingConsumed) return null;
  if (pathname !== "/") return null;
  // Any query params at "/" = an explicit deep link (e.g. a settings section) — honour it.
  if (searchStr && searchStr.replace(/^\?/, "") !== "") return null;
  if (!hasPersistedAuthSession()) return null; // pre-auth — wait for the post-login "/"
  landingConsumed = true;
  const prefs = readLocalPreferences();
  return resolveLandingRoute(prefs.landingView, readLastRoute());
}

// ── Imperative reads for non-React consumers ──────────────────────────────────

/** The shared store's value right now, for a write that patches one group
 *  from an async callback (a render's snapshot may be stale by then). */
export function currentPreferences(): Preferences {
  return store;
}

/** Master sound gate, read imperatively by the Focus chime (features/focus/phase-alert). */
export function areSoundsEnabled(): boolean {
  return store.soundEnabled;
}

// ── Shared module store (mirrors focus-prefs) ─────────────────────────────────

let store: Preferences = readLocalPreferences();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function setStore(next: Preferences): void {
  store = next;
  emit();
}

function getSnapshot(): Preferences {
  return store;
}

function handleStorage(event: StorageEvent): void {
  // A cross-tab write to our key (or a localStorage.clear(), key === null).
  if (event.key !== null && event.key !== LOCAL_STORAGE_KEY) return;
  store = readLocalPreferences();
  applyMotion(store.motion);
  emit();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

// A change made outside Settings (the Tasks sidebar's Customize and Pin, the
// Notes experience switch) reaches the cloud through the one mounted sync
// owner (<PreferencesSync/>, `usePreferences({ syncOwner: true })`), never a
// second reconcile loop (gotchas/supabase.md, Prefs sync). Only the owner
// registers, so the Settings pane's own instance mounting and unmounting never
// drops it (gotchas/notes.md, the "current syncer" slot).
const localPushers = new Set<(next: Preferences) => void>();

/** Change preferences from anywhere (not only Settings): the shared store,
 *  the local mirror and, through the sync owner, the cloud. */
export function updatePreferences(patch: Partial<Preferences>): Preferences {
  const next = sanitizePreferences({ ...store, ...patch });
  setStore(next);
  writeLocalMirror(next);
  applyMotion(next.motion);
  const [push] = localPushers;
  push?.(next);
  return next;
}

export interface UsePreferences {
  preferences: Preferences;
  setPreferences: (patch: Partial<Preferences>) => void;
  reset: () => void;
}

/** Read the shared preferences store reactively, WITHOUT wiring the cross-device
 *  sync engine. For non-settings consumers (the notification-feed filter in
 *  workspace-provider + the dashboard Activity widget) that must react to a local
 *  toggle but must NOT spin a second reconcile loop — cross-device sync is owned
 *  by the single <PreferencesSync/> in main.tsx. */
export function usePreferencesValue(): Preferences {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const moduleOrderKey = () => store.moduleOrder.join(" ");

/** The person's module order alone (SN-13): redraws only when it changes, not on every
 *  preference write, so the app chrome can read it. */
export function useModuleOrder(): readonly HideableModule[] {
  const key = useSyncExternalStore(subscribe, moduleOrderKey, moduleOrderKey);
  return useMemo(() => (key ? (key.split(" ") as HideableModule[]) : []), [key]);
}

/**
 * Whether this person's synced preferences have been read this session
 * (TV-U17). Until then the store may hold a new device's defaults, so
 * anything that acts once per person (Tasks' welcome) waits for it.
 */
export function usePreferencesReady(userId: string | null): boolean {
  return useSyncExternalStore(
    subscribeReconciled,
    () => isDomainReconciled("preferences", userId),
    () => isDomainReconciled("preferences", userId),
  );
}

export function usePreferences(opts?: {
  /** The one app-wide instance that also pushes `updatePreferences` changes. */
  syncOwner?: boolean;
}): UsePreferences {
  const preferences = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // A value won from the cloud (another device) lands in the shared store, so every
  // mounted instance re-renders; keep the localStorage mirror + DOM warm too.
  const applyFromCloud = useCallback((value: Record<string, unknown>, userId?: string) => {
    const cloud = sanitizePreferences(value);
    // The local copy is this person's (not a previous account's on a shared
    // browser): what they've already done in onboarding stays done.
    const mine = !!userId && getSyncMeta("preferences").userId === userId;
    const next = mine
      ? {
          ...cloud,
          tasksOnboarding: mergeOnboardingForward(store.tasksOnboarding, cloud.tasksOnboarding),
          tasksFolds: mergeFoldsForward(store.tasksFolds, cloud.tasksFolds),
          firstVisit: mergeFirstVisitForward(store.firstVisit, cloud.firstVisit),
          lastSeenVersion: newerVersion(store.lastSeenVersion, cloud.lastSeenVersion),
        }
      : cloud;
    setStore(next);
    writeLocalMirror(next);
    applyMotion(next.motion);
  }, []);

  // Every field syncs, so the cloud blob IS the full prefs object (the shared store).
  const { pushLocalChange } = useDomainSync({
    domain: "preferences",
    getLocalSyncable: () => store as unknown as Record<string, unknown>,
    defaults: DEFAULT_PREFERENCES as unknown as Record<string, unknown>,
    sanitizeCloud: (raw) => sanitizePreferences(raw) as unknown as Record<string, unknown>,
    apply: applyFromCloud,
  });

  const syncOwner = opts?.syncOwner ?? false;
  useEffect(() => {
    if (!syncOwner) return;
    const push = (next: Preferences) => pushLocalChange(next as unknown as Record<string, unknown>);
    localPushers.add(push);
    return () => {
      localPushers.delete(push);
    };
  }, [syncOwner, pushLocalChange]);

  const update = useCallback(
    (patch: Partial<Preferences>) => {
      // This instance pushes through its own syncer (not `updatePreferences`,
      // which would push a second time through the owner when this is it).
      const next = sanitizePreferences({ ...store, ...patch });
      setStore(next);
      writeLocalMirror(next);
      applyMotion(next.motion);
      pushLocalChange(next as unknown as Record<string, unknown>);
    },
    [pushLocalChange],
  );

  return {
    preferences,
    setPreferences: update,
    reset: () => update(DEFAULT_PREFERENCES),
  };
}

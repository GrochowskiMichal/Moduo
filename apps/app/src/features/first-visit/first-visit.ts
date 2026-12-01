// First-visit modals (AO-10, REPLAN call 31a, frame M1 in
// .design/auth-onboarding/prototypes/round-4.html): the rules, apart from the UI.
//
// - A module's modal opens only when the module is opened on purpose: its tab
//   or its ⌘ number. The top bar notes that intent just before it navigates
//   (`noteOpenedOnPurpose`); a link, search, a notification or capture never
//   does, so arriving that way shows nothing.
// - The intent is for one module and is spent once the module decides, shown
//   or not. It lapses when the address moves to another module first, so a
//   tab press that never landed can't open the modal on a later arrival.
// - Once per person per module: the stamp lives in the synced preferences
//   (`firstVisit`). Tasks' older `tasksOnboarding.welcomeSeenAt` counts as its
//   stamp, and Tasks keeps writing it for devices on an older build.
// - Help → "Show me around" reopens the current module's modal, whatever the stamp.

import {
  currentPreferences,
  type FirstVisitModule,
  type Preferences,
  updatePreferences,
} from "../../lib/preferences";

/** The top bar noted an on-purpose open; `detail` is the module. */
export const FIRST_VISIT_INTENT_EVENT = "moduo:first-visit:intent";
/** Help → "Show me around"; `detail` is the module. */
export const SHOW_ME_AROUND_EVENT = "moduo:first-visit:show";

const MODULE_PATHS: ReadonlyArray<readonly [string, FirstVisitModule]> = [
  ["/notes", "notes"],
  ["/tasks", "tasks"],
  ["/calendar", "calendar"],
  ["/email", "email"],
  ["/contacts", "contacts"],
  ["/chat", "chat"],
];

/** The module an address belongs to, or null (Home, Settings, anything else). */
export function moduleForPath(pathname: string): FirstVisitModule | null {
  for (const [path, module] of MODULE_PATHS) {
    if (pathname === path || pathname.startsWith(`${path}/`)) return module;
  }
  return null;
}

function announce(event: string, module: FirstVisitModule): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<FirstVisitModule>(event, { detail: module }));
}

let intent: FirstVisitModule | null = null;

/** The person opened this module from its tab or ⌘ number. */
export function noteOpenedOnPurpose(module: FirstVisitModule): void {
  intent = module;
  announce(FIRST_VISIT_INTENT_EVENT, module);
}

/** A tab or ⌘ number is about to open `href`: note it when that's a module. */
export function noteOpenedOnPurposeAt(href: string): void {
  const module = moduleForPath(href);
  if (module) noteOpenedOnPurpose(module);
}

/** Whether an on-purpose open of this module is waiting to be decided. */
export function hasOpenIntent(module: FirstVisitModule): boolean {
  return intent === module;
}

/** Spend the intent for this module; true when there was one. */
export function consumeOpenIntent(module: FirstVisitModule): boolean {
  if (intent !== module) return false;
  intent = null;
  return true;
}

/**
 * The address now shows `module` (null: no module): an intent or a "Show me
 * around" for any other lapses, so neither opens a modal on a later arrival.
 */
export function dropOpenIntentUnless(module: FirstVisitModule | null): void {
  if (intent !== null && intent !== module) intent = null;
  if (showRequest !== null && showRequest !== module) showRequest = null;
}

let showRequest: FirstVisitModule | null = null;

/**
 * Help → "Show me around". A one-shot flag covers a module page that isn't
 * mounted yet (read on mount); the event covers one that is. Both spend it.
 */
export function requestShowMeAround(module: FirstVisitModule): void {
  showRequest = module;
  announce(SHOW_ME_AROUND_EVENT, module);
}

/** Read and clear a "Show me around" waiting for this module. */
export function consumeShowMeAroundRequest(module: FirstVisitModule): boolean {
  if (showRequest !== module) return false;
  showRequest = null;
  return true;
}

/** Forget any intent or request: the shell went away (sign-out, a workspace switch). */
export function forgetFirstVisitRequests(): void {
  intent = null;
  showRequest = null;
}

/** For tests: forget any intent or request. */
export const resetFirstVisitForTests = forgetFirstVisitRequests;

/** When this person saw the module's modal, or null. */
export function firstVisitSeenAt(prefs: Preferences, module: FirstVisitModule): string | null {
  const at = prefs.firstVisit[module];
  if (at) return at;
  return module === "tasks" ? prefs.tasksOnboarding.welcomeSeenAt : null;
}

export type FirstVisitGate = {
  /** This person's synced preferences have been read this session. */
  prefsReady: boolean;
  /** The module has what it needs to judge (Tasks: its tasks are loaded). */
  moduleReady: boolean;
  seen: boolean;
  /** The module says this person already knows it (Tasks: they made tasks here). */
  experienced: boolean;
};

/**
 * What an on-purpose open does: wait for the facts, nothing (seen already),
 * show the modal, or stamp it without showing (someone who knows the module).
 */
export type FirstVisitDecision = "wait" | "none" | "show" | "skip";

export function firstVisitDecision(gate: FirstVisitGate): FirstVisitDecision {
  if (!gate.prefsReady) return "wait";
  if (gate.seen) return "none";
  if (!gate.moduleReady) return "wait";
  return gate.experienced ? "skip" : "show";
}

/** Stamp the module seen (the first stamp stays). Tasks also stamps its older key. */
export function markFirstVisitSeen(module: FirstVisitModule): void {
  const prefs = currentPreferences();
  const at = new Date().toISOString();
  const patch: Partial<Preferences> = {};
  if (!prefs.firstVisit[module]) patch.firstVisit = { ...prefs.firstVisit, [module]: at };
  if (module === "tasks" && !prefs.tasksOnboarding.welcomeSeenAt) {
    patch.tasksOnboarding = { ...prefs.tasksOnboarding, welcomeSeenAt: at };
  }
  if (Object.keys(patch).length > 0) updatePreferences(patch);
}

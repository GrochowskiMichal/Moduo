// HW-47 — Getting started (W51), pure: the five setup steps, the facts that
// tick each one, what a tile of a given size shows, and when the tile leaves
// Home. Frames: the studio's `startW` (studio-group4.js). The steps are
// onboarding call 17 a; their rules are call 30 a (auth-onboarding REPLAN).
//
// Every step reads a real fact, never a stored checkbox (the spec's trap):
//   capture    a task you made yourself, the three teaching tasks Tasks seeds
//              into a new owner's Inbox left out (they're yours too);
//   calendar   a calendar login of your own, not removed;
//   mac        this is the desktop app, or your account has opened it
//              (`user_clients`, a `desktop` row);
//   invite     someone else in the workspace, or an invite waiting;
//   customise  Home is no longer the first Home it was given: a widget added,
//              moved, resized or removed, or a page named, scoped or given a
//              "when" (call 30). The first Home is `createDefaultLayout()`
//              until HW-60's starter pages pass their own.

import type { ClientSurface } from "@contracts/vocabularies";

import type { CalendarAccountModel } from "@/features/calendar/events";
import type { Task } from "@/features/tasks/model";
import type { WorkspaceInvite, WorkspaceMember } from "@/features/workspaces/types";

import type { DashboardLayout, DashboardPage, WidgetType } from "./engine/types";

export const GETTING_STARTED_KIND: WidgetType = "getting-started";
/** The `user_clients` surface the desktop app stamps (the contract's vocabulary). */
const DESKTOP_SURFACE: ClientSurface = "desktop";
export const GETTING_STARTED_NAME = "Getting started";
/** Every step done (the studio's `zq("g4allSet", …)`). */
export const ALL_SET_TITLE = "You're all set";
/** Under it, from 200 px wide. */
export const ALL_SET_DETAIL = "This leaves Home on its own";
/** The detail line shows from this tile width (px; the studio's `r.W >= 200`). */
export const ALL_SET_DETAIL_MIN_W = 200;

export type StepId = "capture" | "calendar" | "mac" | "invite" | "customise";

export interface StepCopy {
  id: StepId;
  title: string;
  /** The next step's button. */
  action: string;
}

/**
 * The five steps, in the studio's order and words. Capture and Calendar have
 * no word of their own in the studio: its first-run frame draws "Start".
 */
export const STEPS: readonly StepCopy[] = [
  { id: "capture", title: "Capture a task", action: "Start" },
  { id: "calendar", title: "Connect a calendar", action: "Start" },
  { id: "mac", title: "Get the Mac app for Mail", action: "Download" },
  { id: "invite", title: "Invite your team", action: "Invite" },
  { id: "customise", title: "Make it yours", action: "Customise" },
];

export type StepFacts = Record<StepId, boolean>;

export const NO_FACTS: StepFacts = {
  capture: false,
  calendar: false,
  mac: false,
  invite: false,
  customise: false,
};

export interface Step extends StepCopy {
  done: boolean;
}

export interface StepsModel {
  steps: Step[];
  done: number;
  total: number;
  /** The first step not done; null when every step is. */
  next: StepId | null;
  allDone: boolean;
}

export function shapeSteps(facts: StepFacts): StepsModel {
  const steps = STEPS.map((s) => ({ ...s, done: facts[s.id] }));
  const done = steps.filter((s) => s.done).length;
  return {
    steps,
    done,
    total: steps.length,
    next: steps.find((s) => !s.done)?.id ?? null,
    allDone: done === steps.length,
  };
}

/** "2 of 5", beside the bar. */
export function progressLabel(done: number, total: number): string {
  return `${done} of ${total}`;
}

// ── What a tile shows ────────────────────────────────────────────────────────

/** From this inner height (px) every step shows, done ones struck through (`r.H >= 220`). */
export const ALL_STEPS_MIN_H = 220;
/** From this inner width (px) the next step has its button, else a chevron (`W >= 260`). */
export const BUTTON_MIN_W = 260;
/** The bar's row and the gap under it (px): 26 + 4, the studio's `r.H - 30`. */
export const PROGRESS_H = 30;

/** Every step (tall tiles), else only the steps left. */
export function listedSteps(model: StepsModel, innerHeight: number): Step[] {
  return innerHeight >= ALL_STEPS_MIN_H ? model.steps : model.steps.filter((s) => !s.done);
}

// ── The facts ────────────────────────────────────────────────────────────────

const TEACHING_EXACT = new Set([
  "Type @, # or / in a task’s name to assign, tag or date it",
  "Press Q on this task to line it up in Focus",
]);
/** The first one names the capture key as the device writes it (and a rebound key). */
const TEACHING_CAPTURE = /^Press .+ anywhere to capture a task$/;

/**
 * One of the three teaching tasks Tasks' welcome puts in a new owner's Inbox
 * (features/tasks/onboarding.ts `teachingTaskTitles`): made in your name, but
 * not something you captured.
 */
export function isTeachingTask(title: string): boolean {
  return TEACHING_EXACT.has(title) || TEACHING_CAPTURE.test(title);
}

/** You made a task yourself (any status), the teaching tasks left out. */
export function capturedATask(
  tasks: readonly Pick<Task, "creatorId" | "title">[],
  userId: string | null,
): boolean {
  if (!userId) return false;
  return tasks.some((t) => t.creatorId === userId && !isTeachingTask(t.title));
}

/** A calendar login of your own that isn't removed. */
export function calendarConnected(
  accounts: readonly Pick<CalendarAccountModel, "ownerId" | "deletedAt">[],
  userId: string | null,
): boolean {
  if (!userId) return false;
  return accounts.some((a) => a.ownerId === userId && !a.deletedAt);
}

/** Someone besides you is in the workspace, or an invite is waiting. */
export function teamInvited(
  members: readonly Pick<WorkspaceMember, "userId" | "isActive" | "removedAt">[],
  invites: readonly Pick<WorkspaceInvite, "status">[],
  userId: string | null,
): boolean {
  const others = members.filter((m) => m.isActive && !m.removedAt && m.userId !== userId);
  return others.length > 0 || invites.some((i) => i.status === "pending");
}

/** The desktop app: this is it, or your account has opened it on some device. */
export function hasMacApp(isDesktop: boolean, surfaces: readonly string[]): boolean {
  return isDesktop || surfaces.includes(DESKTOP_SURFACE);
}

/** A page counts as the person's own once it has a name, a scope or a "when". */
function pageIsOwn(page: DashboardPage): boolean {
  return !!page.name?.trim() || !!page.scope || !!page.when;
}

/**
 * The arrangement of a layout, Getting started itself and every config left
 * out: each page's tiles by kind, size and place. A page left empty without
 * Getting started (it was alone on a page) isn't a page of the person's.
 */
function arrangement(layout: DashboardLayout): string {
  const pages = layout.pages
    .map((page) => ({
      own: pageIsOwn(page),
      tiles: page.widgets
        .filter((w) => w.type !== GETTING_STARTED_KIND)
        .map((w) => `${w.type}:${w.size}:${w.x},${w.y}`)
        .sort(),
    }))
    .filter((p) => p.own || p.tiles.length > 0);
  return JSON.stringify(pages);
}

/**
 * Home is the person's now (call 30): a widget added, moved, resized or taken
 * off, or a page named, scoped or given a "when", against the first Home it
 * was given (`firstHome`).
 */
export function madeItYours(layout: DashboardLayout, firstHome: DashboardLayout): boolean {
  if (layout.pages.some(pageIsOwn)) return true;
  return arrangement(layout) !== arrangement(firstHome);
}

// ── Leaving Home ─────────────────────────────────────────────────────────────

/**
 * How long "You're all set" shows on screen before the tile leaves Home (ms):
 * long enough to be read, and well past the layout's cloud read on opening.
 */
export const ALL_SET_LEAVE_MS = 20_000;

export interface LeaveInput {
  /** Every step done. */
  allDone: boolean;
  /** Every fact read: none still loading or failed. */
  settled: boolean;
  /** The tile can take itself off Home: not a preview, the expanded box or edit mode. */
  live: boolean;
  /**
   * Every step was already done at the first full read after Home opened. A
   * step finished while Home stays open (on another device, say) waits for
   * the next opening: the layout this tab holds may be older than the cloud's,
   * and taking the tile off saves the whole layout.
   */
  doneWhenOpened: boolean;
  /** The tile is on screen (its page showing, the tab visible). */
  seen: boolean;
}

/** Whether the tile may count down to leave Home. */
export function mayLeave(input: LeaveInput): boolean {
  return input.allDone && input.settled && input.live && input.doneWhenOpened && input.seen;
}

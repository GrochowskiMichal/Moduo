// HW-22 — People to reach (W21, specs/home-widgets.md): Needs attention and
// Reconnect merged into one list (H11). Pure and runtime-free: the runtime's
// `contacts.reach` reads the raw signals (contacts, company names and
// open follow-ups) and this turns them into the rows Home draws.
//
// Who is on it, one row per person, the first reason that applies:
//   1. a follow-up due today or late (Needs attention's overdue follow-up,
//      which now counts the day it's due as well);
//   2. a lead quiet for more than 30 days (Needs attention's stale lead);
//   3. anyone else quiet too long: an active contact after 14 days (Needs
//      attention's no-touch), any other status after 30 (Reconnect).
// Archived people are never on it. Someone you put off with Later stays off
// until the day it ends.
//
// "Quiet" is the contact's `updatedAt`, the same proxy both old widgets used
// (the precise cross-entity last touch is still the CO-2 deferral).
//
// The words ("Follow-up due today", "Lead quiet for 3 weeks", "Last talked 6
// weeks ago") live here, never in the widget (the brief's trap).

import type { ReachFollowUp, ReachSignals } from "@/lib/runtime.types.contacts";

import type { Contact } from "./model";
import { normalizeContactStatus } from "./status";

export type { ReachFollowUp, ReachSignals };

export type ReachReason = "follow-up" | "lead-quiet" | "quiet";

/** One person to reach, as the tile draws them. */
export type ReachRow = {
  contactId: string;
  name: string;
  reason: ReachReason;
  /** The reason in words, drawn first ("Follow-up due today"). */
  why: string;
  /** Their company's name, or null. */
  company: string | null;
  /** What the follow-up is about (its task's title); null for a quiet person. */
  about: string | null;
  /** Where Write sends a new mail; null: no address, no Write. */
  email: string | null;
};

/** The thresholds the two old widgets used, kept as they were. */
export const REACH_THRESHOLDS = {
  /** An active contact untouched longer than this (Needs attention's no-touch). */
  activeQuietDays: 14,
  /** A lead untouched longer than this (Needs attention's stale lead). */
  leadQuietDays: 30,
  /** Anyone else untouched longer than this (Reconnect). */
  quietDays: 30,
} as const;

/** How long Later keeps someone off the list. */
export const LATER_DAYS = 7;

const DAY_MS = 86_400_000;

/** A YYYY-MM-DD day as a day count (UTC, so no zone can shift it). */
function dayIndex(day: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

/** The day `days` after `day` (YYYY-MM-DD). */
export function shiftReachDay(day: string, days: number): string {
  const i = dayIndex(day);
  if (i === null) return day;
  return new Date((i + days) * DAY_MS).toISOString().slice(0, 10);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** A span of days in words: "9 days", "3 weeks", "2 months", "1 year". */
export function reachSpan(days: number): string {
  if (days < 14) return plural(days, "day");
  if (days < 60) return plural(Math.floor(days / 7), "week");
  if (days < 365) return plural(Math.floor(days / 30), "month");
  return plural(Math.floor(days / 365), "year");
}

/** A follow-up's words: due today, yesterday, or how long ago. */
export function followUpWhy(daysLate: number): string {
  if (daysLate <= 0) return "Follow-up due today";
  if (daysLate === 1) return "Follow-up due yesterday";
  return `Follow-up due ${reachSpan(daysLate)} ago`;
}

export const leadQuietWhy = (days: number) => `Lead quiet for ${reachSpan(days)}`;
export const quietWhy = (days: number) => `Last talked ${reachSpan(days)} ago`;

/** Later's saved days, read defensively from a widget's config (contact id → the day it ends). */
export function readLater(config: Record<string, unknown>): Record<string, string> {
  const raw = config.later;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [id, until] of Object.entries(raw)) {
    if (typeof until === "string" && dayIndex(until) !== null) out[id] = until;
  }
  return out;
}

/** Later for one person: a week from today, with the days that already ended dropped. */
export function putOffLater(
  later: Readonly<Record<string, string>>,
  contactId: string,
  today: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, until] of Object.entries(later)) if (until > today) out[id] = until;
  out[contactId] = shiftReachDay(today, LATER_DAYS);
  return out;
}

/** Later undone for one person. */
export function bringBack(
  later: Readonly<Record<string, string>>,
  contactId: string,
): Record<string, string> {
  const out = { ...later };
  delete out[contactId];
  return out;
}

export type PeopleToReachInput = ReachSignals & {
  /** Your day, YYYY-MM-DD. */
  today: string;
  now: Date;
  /** Later: contact id → the day they come back (YYYY-MM-DD). */
  later?: Readonly<Record<string, string>>;
};

type Ranked = ReachRow & { rank: number; weight: number };

const RANK: Record<ReachReason, number> = { "follow-up": 0, "lead-quiet": 1, quiet: 2 };

/** The latest follow-up per person: the earliest due day that is today or before. */
function latestFollowUps(
  followUps: readonly ReachFollowUp[],
  todayIndex: number,
): Map<string, ReachFollowUp> {
  const out = new Map<string, ReachFollowUp>();
  for (const f of followUps) {
    const due = dayIndex(f.dueOn);
    if (due === null || due > todayIndex) continue;
    const prev = out.get(f.contactId);
    if (!prev || f.dueOn < prev.dueOn) out.set(f.contactId, f);
  }
  return out;
}

type Reason = Pick<Ranked, "reason" | "why" | "about" | "rank" | "weight">;

/** Why someone is on the list, the first that applies; null: they aren't. */
function reasonFor(
  c: Contact,
  followUp: ReachFollowUp | undefined,
  todayIndex: number,
  now: Date,
): Reason | null {
  const status = normalizeContactStatus(c.status);
  if (status === "archived") return null;
  if (followUp) {
    const late = todayIndex - (dayIndex(followUp.dueOn) ?? todayIndex);
    const about = followUp.title.trim() || null;
    return {
      reason: "follow-up",
      why: followUpWhy(late),
      about,
      rank: RANK["follow-up"],
      weight: late,
    };
  }
  const touched = Date.parse(c.updatedAt);
  if (Number.isNaN(touched)) return null;
  const quiet = Math.floor((now.getTime() - touched) / DAY_MS);
  if (status === "lead") {
    if (quiet <= REACH_THRESHOLDS.leadQuietDays) return null;
    return {
      reason: "lead-quiet",
      why: leadQuietWhy(quiet),
      about: null,
      rank: RANK["lead-quiet"],
      weight: quiet,
    };
  }
  const limit = status === "active" ? REACH_THRESHOLDS.activeQuietDays : REACH_THRESHOLDS.quietDays;
  if (quiet <= limit) return null;
  return { reason: "quiet", why: quietWhy(quiet), about: null, rank: RANK.quiet, weight: quiet };
}

/**
 * The merged list: one row per person, follow-ups first (the latest first),
 * then quiet leads, then everyone else quiet (the longest quiet first; ties by
 * name).
 */
export function peopleToReach(input: PeopleToReachInput): ReachRow[] {
  const { contacts, companies, followUps, today, now, later = {} } = input;
  const todayIndex = dayIndex(today);
  if (todayIndex === null) return [];
  const companyName = new Map(companies.map((c) => [c.id, c.name]));
  const followUpOf = latestFollowUps(followUps, todayIndex);

  const rows: Ranked[] = [];
  for (const c of contacts) {
    const until = later[c.id];
    if (until && until > today) continue;
    const base = {
      contactId: c.id,
      name: c.name.trim() || c.email || "Unnamed",
      company: c.companyId ? (companyName.get(c.companyId) ?? null) : null,
      email: c.email?.trim() || null,
    };
    const reason = reasonFor(c, followUpOf.get(c.id), todayIndex, now);
    if (reason) rows.push({ ...base, ...reason });
  }

  rows.sort((a, b) => a.rank - b.rank || b.weight - a.weight || a.name.localeCompare(b.name));
  return rows.map(({ rank: _rank, weight: _weight, ...row }) => row);
}

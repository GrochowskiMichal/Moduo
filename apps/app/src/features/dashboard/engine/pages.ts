// HW-6 — a page's name, what it's about (scope) and its "when", as pure rules.
//
// - Names on demand (H7 b): a page shows its own name, else its scope's name,
//   else "Page N". Nothing here stores a default name: clearing the name falls
//   back to the scope's.
// - A "when" (H36 b) is a time window on chosen weekdays, or a status
//   (focusing, in a meeting). Home opens on the first page in order whose rule
//   matches (first match wins), else on the page you left. It's picked once,
//   when Home opens: nothing here runs while Home is on screen.
// - A rule this client can't read (a newer client's) is kept in the layout and
//   never matched.
//
// The layout ops are immutable, like `grid-engine.ts`'s page ops, and keep every
// other field of the page (a newer client's included).

import {
  type DashboardLayout,
  type DashboardPage,
  LAYOUT_VERSION,
  type PageScope,
  type PageWhen,
} from "./types";

/** The statuses a page can follow (H36 b). */
export const WHEN_STATUSES = ["focusing", "meeting"] as const;
export type WhenStatus = (typeof WHEN_STATUSES)[number];

/** A "when" this client reads. Days are ISO weekdays: Monday is 1, Sunday 7. */
export type WhenRule =
  | { kind: "times"; days: number[]; from: string; to: string }
  | { kind: "status"; status: WhenStatus };

/** What a "when" is checked against: the clock where you are and what you're doing. */
export interface WhenContext {
  /** ISO weekday, 1 (Monday) to 7 (Sunday). */
  weekday: number;
  /** Minutes since midnight, 0…1439. */
  minutes: number;
  focusing: boolean;
  inMeeting: boolean;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "07:30" → 450; null for anything else. */
export function clockMinutes(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = HHMM.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Read a stored "when"; null for none, or for a rule this client doesn't know (kept, never matched). */
export function readWhen(raw: PageWhen | undefined): WhenRule | null {
  if (!raw) return null;
  if (raw.kind === "status") {
    return (WHEN_STATUSES as readonly unknown[]).includes(raw.status)
      ? { kind: "status", status: raw.status as WhenStatus }
      : null;
  }
  if (raw.kind === "times") {
    const from = clockMinutes(raw.from);
    const to = clockMinutes(raw.to);
    if (from === null || to === null || from === to) return null;
    const days = Array.isArray(raw.days)
      ? [...new Set(raw.days.filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7))]
      : [];
    if (days.length === 0) return null;
    return {
      kind: "times",
      days: days.sort((a, b) => a - b),
      from: raw.from as string,
      to: raw.to as string,
    };
  }
  return null;
}

/** A rule as it's stored. */
export function writeWhen(rule: WhenRule): PageWhen {
  return rule.kind === "status"
    ? { kind: "status", status: rule.status }
    : { kind: "times", days: [...rule.days], from: rule.from, to: rule.to };
}

/**
 * Whether a rule matches now. A window that ends before it starts runs past
 * midnight: 22:00 to 02:00 on Friday covers Friday night and early Saturday
 * (its start day is the one that counts). The end is exclusive.
 */
export function whenMatches(rule: WhenRule, ctx: WhenContext): boolean {
  if (rule.kind === "status") return rule.status === "focusing" ? ctx.focusing : ctx.inMeeting;
  const from = clockMinutes(rule.from)!;
  const to = clockMinutes(rule.to)!;
  if (from < to) return rule.days.includes(ctx.weekday) && ctx.minutes >= from && ctx.minutes < to;
  if (ctx.minutes >= from) return rule.days.includes(ctx.weekday);
  if (ctx.minutes < to) return rule.days.includes(ctx.weekday === 1 ? 7 : ctx.weekday - 1);
  return false;
}

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** The weekday's short name (1 → "Mon"). */
export function weekdayShort(day: number): string {
  return WEEKDAY_SHORT[day - 1] ?? "";
}

function daysPhrase(days: readonly number[]): string {
  const key = days.join(",");
  if (key === "1,2,3,4,5") return "weekday";
  if (key === "6,7") return "weekend";
  if (key === "1,2,3,4,5,6,7") return "";
  return days.map(weekdayShort).join(", ");
}

/**
 * The rule in a few words, for the dots and the Page box: "weekday mornings",
 * "weekend evenings", "Mon, Wed 09:00 to 11:00", "while focusing".
 */
export function describeWhen(rule: WhenRule): string {
  if (rule.kind === "status") return rule.status === "focusing" ? "while focusing" : "in a meeting";
  const from = clockMinutes(rule.from)!;
  const to = clockMinutes(rule.to)!;
  const days = daysPhrase(rule.days);
  // A named part of the day only for windows inside it; anything else says its times.
  let part: string | null = null;
  if (from < to && from >= 5 * 60 && to <= 12 * 60) part = "mornings";
  else if (from < to && from >= 12 * 60 && to <= 18 * 60) part = "afternoons";
  else if (from >= 17 * 60 && (to > from || to <= 4 * 60)) part = "evenings";
  if (part) return days === "" ? `every day, ${part}` : `${days} ${part}`;
  const times = `${rule.from} to ${rule.to}`;
  return days === "" ? `every day, ${times}` : `${days} ${times}`;
}

/** What a page reads as by the dots: its name, else its scope's name, else "Page N". */
export function pageLabel(page: DashboardPage, index: number): string {
  const name = page.name?.trim();
  if (name) return name;
  const scoped = page.scope?.label?.trim();
  if (scoped) return scoped;
  return `Page ${index + 1}`;
}

/** The page Home opens on, and why (the reason shows by the dots for a second, H87 a). */
export interface OpeningPage {
  pageId: string;
  /** "weekday mornings" when a "when" picked it; null when it's the page you left. */
  reason: string | null;
}

/**
 * The page Home opens on (H36 b): the first page in order whose "when" matches
 * now, else the remembered page if it still exists, else the first page.
 */
export function openingPage(
  layout: DashboardLayout,
  ctx: WhenContext,
  remembered: string | null,
): OpeningPage {
  for (const page of layout.pages) {
    const rule = readWhen(page.when);
    if (rule && whenMatches(rule, ctx)) return { pageId: page.id, reason: describeWhen(rule) };
  }
  const kept = remembered && layout.pages.some((p) => p.id === remembered) ? remembered : null;
  return { pageId: kept ?? layout.pages[0]?.id ?? "home", reason: null };
}

/** The weekday and minutes of `at` in a time zone (the saved Time & region zone). */
export function zonedClock(at: Date, timeZone?: string): Pick<WhenContext, "weekday" | "minutes"> {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(at);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const weekday = WEEKDAY_SHORT.indexOf(get("weekday") as (typeof WEEKDAY_SHORT)[number]) + 1;
    const minutes = Number(get("hour")) * 60 + Number(get("minute"));
    if (weekday >= 1 && Number.isFinite(minutes)) return { weekday, minutes };
  } catch {
    /* an unknown zone: the device's clock below */
  }
  return {
    weekday: at.getDay() === 0 ? 7 : at.getDay(),
    minutes: at.getHours() * 60 + at.getMinutes(),
  };
}

// ── Layout ops ──────────────────────────────────────────────────────────────

/** A page's name, what it's about and its "when", as the Page box edits them. */
export interface PagePatch {
  /** Empty or blank clears it (the page then reads as its scope's name). */
  name?: string | null;
  scope?: PageScope | null;
  when?: PageWhen | null;
}

/** Apply a patch to one page; every other field (a newer client's too) stays. */
export function updatePage(
  layout: DashboardLayout,
  pageId: string,
  patch: PagePatch,
): DashboardLayout {
  if (!layout.pages.some((p) => p.id === pageId)) return layout;
  return {
    version: LAYOUT_VERSION,
    pages: layout.pages.map((page) => {
      if (page.id !== pageId) return page;
      const next: DashboardPage = { ...page };
      if (patch.name !== undefined) {
        const name = patch.name?.trim();
        if (name) next.name = name;
        else delete next.name;
      }
      if (patch.scope !== undefined) {
        if (patch.scope) next.scope = { ...patch.scope };
        else delete next.scope;
      }
      if (patch.when !== undefined) {
        if (patch.when) next.when = structuredClone(patch.when);
        else delete next.when;
      }
      return next;
    }),
  };
}

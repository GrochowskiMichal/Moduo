// Send later's times (CF-8, call 14; round 6 frame 9 a2): Tomorrow 9:00,
// Monday 9:00, or a picked date and time. Every wall-clock time is the
// sender's own (Time & region's zone, never the device's or the server's);
// what goes to the server is an instant. Built on Later's helpers
// (catchup/later-times.ts), whose pick bounds (the future, within a year) are
// the server's too.

import { instantOf, wallIn } from "../catchup/later-times";

export type SendLaterChoiceId = "tomorrow" | "monday";

export type SendLaterChoice = {
  id: SendLaterChoiceId;
  label: string;
  at: Date;
};

type Day = { y: number; mo: number; d: number };

function addDays(day: Day, days: number): Day {
  const t = new Date(Date.UTC(day.y, day.mo - 1, day.d + days));
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 0 = Sunday … 6 = Saturday, for a calendar day. */
function weekday(day: Day): number {
  return new Date(Date.UTC(day.y, day.mo - 1, day.d)).getUTCDay();
}

/** Whole days from `a` to `b` (calendar days, DST-proof). */
function daysBetween(a: Day, b: Day): number {
  return Math.round(
    (Date.UTC(b.y, b.mo - 1, b.d) - Date.UTC(a.y, a.mo - 1, a.d)) / (24 * 60 * 60 * 1000),
  );
}

const NINE = { h: 9, mi: 0 };

/**
 * The quick times from `now`, in `zone`: tomorrow at 9:00 and next Monday at
 * 9:00 (a week on when today is Monday). On a Sunday they're the same moment,
 * so only Tomorrow is offered.
 */
export function sendLaterChoices(now: Date, zone: string): SendLaterChoice[] {
  const today = wallIn(now, zone);
  const tomorrow = addDays(today, 1);
  const out: SendLaterChoice[] = [
    { id: "tomorrow", label: "Tomorrow", at: instantOf({ ...tomorrow, ...NINE }, zone) },
  ];
  const toMonday = (8 - weekday(today)) % 7 || 7;
  if (toMonday !== 1) {
    out.push({
      id: "monday",
      label: "Monday",
      at: instantOf({ ...addDays(today, toMonday), ...NINE }, zone),
    });
  }
  return out;
}

/** A time as the person's clock reads it ("09:00", "9:00 AM"), as `clockOptions` does. */
export function clockTime(at: Date, zone: string, hour12: boolean): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: hour12 ? "h12" : "h23",
  }).format(at);
}

/**
 * When a scheduled message goes, as its row says it: "Sends today 17:30",
 * "Sends tomorrow 9:00 AM", "Sends Monday 09:00" within the week, then the
 * date ("Sends Dec 24 09:00", with the year when it isn't this one).
 */
export function scheduledLabel(at: Date, now: Date, zone: string, hour12: boolean): string {
  const time = clockTime(at, zone, hour12);
  const day = wallIn(at, zone);
  const today = wallIn(now, zone);
  const ahead = daysBetween(today, day);
  if (ahead <= 0) return `Sends today ${time}`;
  if (ahead === 1) return `Sends tomorrow ${time}`;
  if (ahead < 7) {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(at);
    return `Sends ${name} ${time}`;
  }
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    month: "short",
    day: "numeric",
    ...(day.y !== today.y ? { year: "numeric" } : {}),
  }).format(at);
  return `Sends ${date} ${time}`;
}

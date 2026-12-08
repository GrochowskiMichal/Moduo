// Quiet hours (Settings → Notifications): is it quiet now for this person? Apart from
// time-region.ts, which loads with the first screen, because only lazily loaded code
// (Mail's notifications) asks.

import type { TimeRegion } from "./time-region";

/** Minutes past midnight of a "HH:MM" clock. */
function clockMinutes(clock: string): number {
  const [h, m] = clock.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** The wall-clock minutes past midnight of `at` in `zone` (UTC when unreadable). */
function zoneMinutes(at: Date, zone: string | null): number {
  const read = (tz: string) => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(at);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    return (h % 24) * 60 + m;
  };
  try {
    return read(zone || "UTC");
  } catch {
    return read("UTC");
  }
}

/**
 * Is it quiet hours at `at` for this person (their saved zone, else UTC, as
 * the server's `time_region__quiet_now` reads it)? A range whose start is
 * after its end crosses midnight (19:00 → 9:00). Pure.
 */
export function isQuietNow(
  region: Pick<TimeRegion, "quietHours" | "timeZone">,
  at: Date = new Date(),
): boolean {
  const { on, from, to } = region.quietHours;
  if (!on || !from || !to || from === to) return false;
  const now = zoneMinutes(at, region.timeZone);
  const start = clockMinutes(from);
  const end = clockMinutes(to);
  return start < end ? now >= start && now < end : now >= start || now < end;
}

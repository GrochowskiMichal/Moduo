// HW-40 — a day's light for Clock's Day and World faces (spec assumption 8,
// H32 b): sunrise and sunset per time zone from the tz database's own
// coordinates, no network. Pure.
//
// zones.json: every zone in tzdata 2026c's zone1970.tab, filled in from the
// same release's zone.tab for the zones zone1970 folds into another (Europe/
// Oslo, Europe/Stockholm, …), which Intl still returns. [latitude, longitude]
// in degrees, east and north positive. A zone in neither (UTC, Etc/…) has no
// band. To refresh it, parse both files again (coordinates are ±DDMM[SS]
// ±DDDMM[SS]) and keep zone1970's row when a zone is in both.
//
// zone-aliases.json: tzdata 2026c's links (the `backward` names, as tzdata.zi
// lists them) for the old ids some engines still return (WebKit gives
// Asia/Calcutta, Europe/Kiev, Asia/Saigon), each pointing at the zone of the
// same place. Links tzdata merged only by shared rules (Africa/Timbuktu →
// Abidjan, Pacific/Truk → Port Moresby) are left out: no band beats a far
// city's band. Iceland and Africa/Asmera point at their own city.
//
// The sun: the sunrise equation (Wikipedia, "Sunrise equation"), good to a
// minute or two away from the poles, with the standard −0.833° for refraction
// and the sun's radius.

import ALIASES from "./zone-aliases.json";
import ZONES from "./zones.json";

const COORDS = ZONES as unknown as Record<string, readonly [number, number]>;
const CURRENT = ALIASES as Record<string, string>;

/** The current id for an old one ("Asia/Calcutta" → "Asia/Kolkata"); else the id itself. */
export function currentZone(zone: string): string {
  return CURRENT[zone] ?? zone;
}

/** Whether the zone is an old id that names another zone. */
export function isOldZone(zone: string): boolean {
  return zone in CURRENT;
}

const DAY_MS = 86_400_000;
const J1970 = 2440587.5;
const J2000 = 2451545;
const RAD = Math.PI / 180;

/** A zone's [latitude, longitude], or null when the database has none. */
export function zoneCoords(zone: string): readonly [number, number] | null {
  return COORDS[zone] ?? COORDS[currentZone(zone)] ?? null;
}

/** Minutes the zone's wall clock is ahead of UTC at `at` (negative behind). */
export function zoneOffsetMinutes(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const wall = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  const utc = Math.floor(at.getTime() / 60_000) * 60_000;
  return Math.round((wall - utc) / 60_000);
}

/** The minute of the day (0–1439) on the zone's wall clock at `at`. */
export function zoneMinutes(zone: string, at: Date): number {
  const m = Math.floor(at.getTime() / 60_000) + zoneOffsetMinutes(zone, at);
  return ((m % 1440) + 1440) % 1440;
}

/** The zone's calendar date at `at`, as a UTC midnight (ms). */
function zoneDate(zone: string, at: Date): number {
  const local = at.getTime() + zoneOffsetMinutes(zone, at) * 60_000;
  return Math.floor(local / DAY_MS) * DAY_MS;
}

export interface SunTimes {
  /** Sunrise and sunset (ms, UTC); null on a polar day or night. */
  rise: number | null;
  set: number | null;
  /** "day" when the sun never sets, "night" when it never rises. */
  polar: "day" | "night" | null;
}

/** Sunrise and sunset for the solar day numbered `n` (days since J2000) at a place. */
function sunForDay(n: number, lat: number, lon: number): SunTimes & { transit: number } {
  const jStar = n - lon / 360;
  const m = (357.5291 + 0.98560028 * jStar) % 360;
  const c =
    1.9148 * Math.sin(m * RAD) + 0.02 * Math.sin(2 * m * RAD) + 0.0003 * Math.sin(3 * m * RAD);
  const lambda = (m + c + 180 + 102.9372) % 360;
  const transit = J2000 + jStar + 0.0053 * Math.sin(m * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
  const sinDec = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosW =
    (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDec) / (Math.cos(lat * RAD) * cosDec);
  const toMs = (j: number) => (j - J1970) * DAY_MS;
  if (cosW < -1) return { rise: null, set: null, polar: "day", transit: toMs(transit) };
  if (cosW > 1) return { rise: null, set: null, polar: "night", transit: toMs(transit) };
  const w = Math.acos(cosW) / RAD;
  return {
    rise: toMs(transit - w / 360),
    set: toMs(transit + w / 360),
    polar: null,
    transit: toMs(transit),
  };
}

/** Sunrise and sunset on the zone's date at `at`, at the zone's coordinates; null for an unknown zone. */
export function sunTimes(zone: string, at: Date): SunTimes | null {
  const coords = zoneCoords(zone);
  if (!coords) return null;
  const [lat, lon] = coords;
  const date = zoneDate(zone, at);
  // The solar day whose noon falls on the zone's date (far from Greenwich the
  // nearest day number can be a day off: step until the noon lands on it).
  let n = Math.round((date + DAY_MS / 2) / DAY_MS + J1970 - J2000 + 0.0008);
  let sun = sunForDay(n, lat, lon);
  for (let i = 0; i < 2; i++) {
    const noonDate = zoneDate(zone, new Date(sun.transit));
    if (noonDate === date) break;
    n += noonDate < date ? 1 : -1;
    sun = sunForDay(n, lat, lon);
  }
  return { rise: sun.rise, set: sun.set, polar: sun.polar };
}

export interface DayLight {
  /** Now, sunrise and sunset as minutes of the zone's day (0–1439). */
  now: number;
  rise: number | null;
  set: number | null;
  polar: "day" | "night" | null;
}

/** Today's light in a zone, on its own clock: the band a face draws. Null for an unknown zone. */
export function dayLight(zone: string, at: Date): DayLight | null {
  const sun = sunTimes(zone, at);
  if (!sun) return null;
  const mins = (ms: number | null) => (ms === null ? null : zoneMinutes(zone, new Date(ms)));
  return { now: zoneMinutes(zone, at), rise: mins(sun.rise), set: mins(sun.set), polar: sun.polar };
}

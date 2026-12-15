// HW-40 — Clock (W44): the pure half. Its config, its places, and the layout
// each face takes in a room, as studio-group4.js `clockW` draws them. The body
// (ui/widgets/clock-widget.tsx) measures text and draws; this decides.

import { DISPLAY_STEPS, type DisplayStep } from "../kit/fit";
import { currentZone, zoneOffsetMinutes } from "./solar";

/** Up to four places in World, here included (H34 a). */
export const MAX_CLOCK_PLACES = 4;

export interface ClockConfig {
  /** Places beside here, in order (the config key `timezones` predates HW-40). */
  zones: string[];
  /** The second hand (H31 b): off by default, never under reduced motion. */
  seconds: boolean;
}

export function readClockConfig(config: Record<string, unknown>): ClockConfig {
  const raw = Array.isArray(config.timezones) ? (config.timezones as unknown[]) : [];
  const zones = raw
    .filter((z): z is string => typeof z === "string" && z.length > 0)
    .filter((z, i, all) => all.indexOf(z) === i)
    .slice(0, MAX_CLOCK_PLACES - 1);
  return { zones, seconds: config.seconds === true };
}

/** "America/New_York" → "New York"; an old id reads as today's city ("Europe/Kiev" → "Kyiv"). */
export function zoneCity(zone: string): string {
  const current = currentZone(zone);
  return (current.split("/").at(-1) ?? current).replace(/_/g, " ");
}

/** "Same time", "1 h behind", "8 h ahead", "5 h 30 min ahead". */
export function relativeLabel(diffMinutes: number): string {
  if (diffMinutes === 0) return "Same time";
  const abs = Math.abs(diffMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const amount = h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
  return `${amount} ${diffMinutes > 0 ? "ahead" : "behind"}`;
}

export interface ClockPlace {
  zone: string;
  city: string;
  /** "Here" for the person's own zone, else how far ahead or behind. */
  relative: string;
  here: boolean;
}

/** Here first, then the configured places, each with how far it is from here. */
export function clockPlaces(here: string, zones: readonly string[], at: Date): ClockPlace[] {
  const base = zoneOffsetMinutes(here, at);
  const others = zones.filter((z) => z !== here);
  return [
    { zone: here, city: zoneCity(here), relative: "Here", here: true },
    ...others.map((zone) => ({
      zone,
      city: zoneCity(zone),
      relative: relativeLabel(zoneOffsetMinutes(zone, at) - base),
      here: false,
    })),
  ];
}

// ── Time and date ──────────────────────────────────────────────────────────

function parts(at: Date, zone: string, options: Intl.DateTimeFormatOptions, locale?: string) {
  const out: Record<string, string> = {};
  const format = new Intl.DateTimeFormat(locale, { timeZone: zone, ...options });
  for (const p of format.formatToParts(at)) out[p.type] = p.value;
  return out;
}

/** "10:40", or "9:05" on a 12-hour clock: a face's number never carries AM or PM. */
export function clockTime(at: Date, zone: string, hour12: boolean): string {
  const p = parts(
    at,
    zone,
    { hour: hour12 ? "numeric" : "2-digit", minute: "2-digit", hourCycle: hour12 ? "h12" : "h23" },
    "en-US",
  );
  return `${p.hour}:${p.minute}`;
}

/** The person's date order (Settings → Time & region). */
export type ClockDateOrder = "day_month" | "month_day";

/** "Monday 14 December" / "Monday, December 14". */
export function clockDateLong(
  at: Date,
  zone: string,
  order: ClockDateOrder,
  locale?: string,
): string {
  const p = parts(at, zone, { weekday: "long", day: "numeric", month: "long" }, locale);
  return order === "day_month"
    ? `${p.weekday} ${p.day} ${p.month}`
    : `${p.weekday}, ${p.month} ${p.day}`;
}

/** "Mon 14 Dec" / "Mon, Dec 14". */
export function clockDateShort(
  at: Date,
  zone: string,
  order: ClockDateOrder,
  locale?: string,
): string {
  const p = parts(at, zone, { weekday: "short", day: "numeric", month: "short" }, locale);
  return order === "day_month"
    ? `${p.weekday} ${p.day} ${p.month}`
    : `${p.weekday}, ${p.month} ${p.day}`;
}

/** A minute of the day as the clock shows it: "07:39", or "7:39" on a 12-hour clock. */
export function minuteLabel(m: number, hour12: boolean): string {
  const h = Math.floor(m / 60) % 24;
  const mm = String(m % 60).padStart(2, "0");
  return hour12 ? `${h % 12 || 12}:${mm}` : `${String(h).padStart(2, "0")}:${mm}`;
}

/** Whether the sun is up at `now`; a sunset after local midnight (Reykjavik in June) wraps. */
export function sunIsUp(now: number, rise: number, set: number): boolean {
  return rise <= set ? now >= rise && now < set : now >= rise || now < set;
}

/** Day's line: "Sunset 15:24" while the sun is up, else "Sunrise 07:39". Null without a sun. */
export function sunLine(
  now: number,
  rise: number | null,
  set: number | null,
  hour12: boolean,
): string | null {
  if (rise === null || set === null) return null;
  return sunIsUp(now, rise, set)
    ? `Sunset ${minuteLabel(set, hour12)}`
    : `Sunrise ${minuteLabel(rise, hour12)}`;
}

// ── Layouts ────────────────────────────────────────────────────────────────

export interface Room {
  width: number;
  height: number;
}

/** A text's width at a display step, px (measured in the DOM, in the face's font). */
export type StepWidth = (text: string, step: DisplayStep) => number;

/** The largest step at which `text` fits `maxWidth` × `maxHeight`; 0 when even 32 doesn't. */
export function fitStep(
  width: StepWidth,
  text: string,
  maxWidth: number,
  maxHeight: number,
): DisplayStep | 0 {
  for (let i = DISPLAY_STEPS.length - 1; i >= 0; i--) {
    const s = DISPLAY_STEPS[i];
    if (s <= maxHeight && width(text, s) <= maxWidth) return s;
  }
  return 0;
}

/** The date caption's line: 16 px and the 6 px between it and the number. */
export const CAPTION_ROOM = 22;

export interface NumeralsLayout {
  /** One line ("10:40") or hours over minutes. */
  lines: "line" | "stack";
  withDate: boolean;
  step: DisplayStep | 0;
}

/**
 * Numerals (`clockW`): the time as large as it goes, one line or hours over
 * minutes, with the date under it when there's room. A tall room breaks a
 * tie toward hours over minutes.
 */
export function numeralsLayout(room: Room, width: StepWidth, time: string): NumeralsLayout {
  const { width: w, height: h } = room;
  const candidates: NumeralsLayout[] = [
    { lines: "line", withDate: true, step: fitStep(width, time, w, h - CAPTION_ROOM) },
    { lines: "stack", withDate: true, step: fitStep(width, "00", w, (h - CAPTION_ROOM) / 2) },
    { lines: "line", withDate: false, step: fitStep(width, time, w, h) },
    { lines: "stack", withDate: false, step: fitStep(width, "00", w, h / 2) },
  ];
  const tall = h >= w * 0.75;
  return candidates.reduce((a, b) =>
    b.step > a.step ||
    (b.step === a.step && tall && b.lines === "stack" && Number(b.withDate) >= Number(a.withDate))
      ? b
      : a,
  );
}

export interface DialLayout {
  /** The dial's diameter, px. */
  size: number;
  /** Wide rooms put the time and date beside the dial. */
  wide: boolean;
  /** Wide: whether the column beside it has room (120 px). */
  beside: boolean;
  /** Wide: the long date when the column is 150 px or more. */
  longDate: boolean;
  /** Not wide: the place (and date from 160 px) under the dial. */
  label: "none" | "place" | "placeAndDate";
  /** Minute ticks from 140 px, numerals 12, 3, 6, 9 from 200 px. */
  minuteTicks: boolean;
  numerals: boolean;
}

export function dialLayout(room: Room): DialLayout {
  const { width: w, height: h } = room;
  const wide = w > h * 1.6;
  const size = Math.floor(
    wide ? Math.min(h, w * 0.5) : Math.min(w, h - (h - Math.min(w, h) >= 24 ? 24 : 0)),
  );
  const column = w - size - 24;
  return {
    size,
    wide,
    beside: wide && column >= 120,
    longDate: wide && column >= 150,
    label: wide || h - size < 24 ? "none" : w >= 160 ? "placeAndDate" : "place",
    minuteTicks: size >= 140,
    numerals: size >= 200,
  };
}

export interface DayLayout {
  /** The band's height, px. */
  bandHeight: 12 | 18 | 28;
  /** Hour labels (00, 06, 12, 18) under the band. */
  labels: boolean;
  /** The room the time may take, px. */
  timeHeight: number;
}

/** Day: the time over today's light (`clockW`'s "day"). */
export function dayLayout(room: Room): DayLayout {
  const { width: w, height: h } = room;
  const labels = w >= 200 && h >= 120;
  const bandHeight = h >= 220 ? 28 : h >= 130 ? 18 : 12;
  return { bandHeight, labels, timeHeight: h - bandHeight - (labels ? 18 : 0) - 22 - 14 };
}

export interface WorldLayout {
  /** Narrow (under 160 px): each place as its name over its time. */
  narrow: boolean;
  /** How many places show. */
  count: number;
  /** Each row's height, px (wide layout). */
  rowHeight: number;
  /** The time's display step, or 0 for the 20 px row size. */
  timeStep: DisplayStep | 0;
  /** Each place's own day as a small band, from 260 px wide. */
  bands: boolean;
  /** "1 h behind" under the name, from 52 px rows. */
  relative: boolean;
}

/** World: up to four places, each with its time (`clockW`'s "world"). */
export function worldLayout(room: Room, places: number, large: boolean): WorldLayout {
  const { width: w, height: h } = room;
  const narrow = w < 160;
  const wanted = large || h >= 230 ? 4 : w >= 200 ? 3 : 2;
  const fits = narrow ? Math.floor(h / 52) : Math.floor(h / 34);
  const count = Math.max(1, Math.min(wanted, fits, places));
  const rowHeight = Math.floor(h / count);
  let timeStep: DisplayStep | 0 = 0;
  if (rowHeight >= 64) {
    const target = Math.min(rowHeight * 0.5, 64);
    for (const s of DISPLAY_STEPS) if (s <= target) timeStep = s;
  }
  return {
    narrow,
    count,
    rowHeight,
    timeStep,
    bands: !narrow && w >= 260,
    relative: !narrow && rowHeight >= 52,
  };
}

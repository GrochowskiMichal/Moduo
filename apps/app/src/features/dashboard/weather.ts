// DB-6 → HW-41 — Weather (W45), the pure half: the open-meteo request, the
// widget's config (place and °C/°F), the readings the Home data source keeps
// per place, and what each face (Number, Sky, Chart) shows in a room, as
// studio-group4.js `weatherW` draws them. No IO and no React: the source's
// fetch lives in weather-source.ts (loaded on demand), the body in
// ui/widgets/weather-widget.tsx.
//
// Times. open-meteo answers in the place's own wall clock (`timezone=auto`),
// so a reading keeps its times as "wall-clock ms": the place's local date and
// time read as if it were UTC. `placeNow` turns now into the same scale with
// the place's offset, and `wallTime` prints one with the UTC getters. That way
// a Warsaw tile in a Tokyo browser says Warsaw's sunrise, never Tokyo's.

import type { DashboardLayout } from "./engine/types";

export const OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast";
export const OPEN_METEO_GEOCODE = "https://geocoding-api.open-meteo.com/v1/search";

/**
 * Now, today and tomorrow for one place, in °C (the tile converts, so a units
 * switch needs no read): the current sky, the hours (Chart, and what changes
 * next), the day's high and low, sunrise and sunset (Sky). No key needed.
 */
export function forecastUrl(lat: number, lon: number): string {
  return (
    `${OPEN_METEO_FORECAST}?latitude=${lat}&longitude=${lon}` +
    "&current=temperature_2m,weather_code,is_day" +
    "&hourly=temperature_2m,weather_code" +
    "&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset" +
    "&timezone=auto&forecast_days=2"
  );
}

export function geocodeUrl(query: string): string {
  return `${OPEN_METEO_GEOCODE}?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;
}

/** WMO weather-interpretation code → a short human label. */
export function weatherLabel(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code <= 48) return "Fog";
  if (code <= 55) return "Drizzle";
  if (code <= 65) return "Rain";
  if (code <= 67) return "Freezing rain";
  if (code <= 75) return "Snow";
  if (code <= 77) return "Snow grains";
  if (code <= 82) return "Showers";
  if (code <= 86) return "Snow showers";
  return "Thunderstorm";
}

/** The drawn icon for a sky (never an emoji): ui/widgets/weather-icons maps each to a line icon. */
export type WeatherIconKey =
  | "sun"
  | "moon"
  | "cloudSun"
  | "cloudMoon"
  | "cloud"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "storm";

/** WMO code → its drawn icon, the clear and partly cloudy skies day/night aware. */
export function weatherIcon(code: number, isDay: boolean): WeatherIconKey {
  if (code === 0) return isDay ? "sun" : "moon";
  if (code <= 2) return isDay ? "cloudSun" : "cloudMoon";
  if (code === 3) return "cloud";
  if (code <= 48) return "fog";
  if (code <= 57) return "drizzle";
  if (code <= 67) return "rain";
  if (code <= 77) return "snow";
  if (code <= 82) return "rain";
  if (code <= 86) return "snow";
  return "storm";
}

/** Rain, snow or a storm: anything from drizzle (51) up. */
export function isWet(code: number): boolean {
  return code >= 51;
}

// ── Units ────────────────────────────────────────────────────────────────────

export type TempUnit = "c" | "f";
export const TEMP_UNITS: readonly TempUnit[] = ["c", "f"];
export const TEMP_UNIT_LABELS: Record<TempUnit, string> = { c: "°C", f: "°F" };

/** The regions that read Fahrenheit (the US and its territories, Liberia, Myanmar…). */
const FAHRENHEIT_REGIONS = new Set(["US", "LR", "MM", "BS", "BZ", "KY", "PW", "PR", "GU", "VI"]);

/** °F where the person's locale reads it, else °C: a new tile's default. */
export function defaultTempUnit(locale: string | undefined): TempUnit {
  if (!locale) return "c";
  try {
    const region = new Intl.Locale(locale).maximize().region;
    return region && FAHRENHEIT_REGIONS.has(region) ? "f" : "c";
  } catch {
    return "c";
  }
}

/** A °C value in the unit, rounded. */
export function toUnit(celsius: number, unit: TempUnit): number {
  // `+ 0` turns -0 into 0, so a value just under zero reads "0°", never "-0°".
  return Math.round(unit === "f" ? celsius * 1.8 + 32 : celsius) + 0;
}

/** "4°", "39°", "-18°": the unit is the tile's setting, so the number carries only the degree sign. */
export function degrees(celsius: number, unit: TempUnit): string {
  return `${toUnit(celsius, unit)}°`;
}

// ── Config and places ────────────────────────────────────────────────────────

export interface WeatherPlace {
  /** The source's key for the place: its coordinates to two decimals (about 1 km). */
  key: string;
  lat: number;
  lon: number;
}

/** "52.23,21.01": one key per place, so two tiles on the same city share one read. */
export function placeKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

export interface WeatherConfig {
  /** As picked: "Warsaw, Poland". Empty when unset. */
  city: string;
  place: WeatherPlace | null;
  units: TempUnit;
}

function finite(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** A tile's place and units (keys weatherCity, weatherLat, weatherLon, units). */
export function readWeatherConfig(
  config: Record<string, unknown>,
  fallbackUnit: TempUnit,
): WeatherConfig {
  const lat = finite(config.weatherLat);
  const lon = finite(config.weatherLon);
  const city = typeof config.weatherCity === "string" ? config.weatherCity : "";
  const units = config.units === "c" || config.units === "f" ? config.units : fallbackUnit;
  return {
    city,
    place: lat === null || lon === null ? null : { key: placeKey(lat, lon), lat, lon },
    units,
  };
}

/** "Warsaw, Poland" → "Warsaw": the tile names the city alone. */
export function shortCity(city: string): string {
  return city.split(",")[0]?.trim() ?? "";
}

/** Every place a Weather tile on Home shows, once each, in a stable order. */
export function weatherPlaces(layout: DashboardLayout): WeatherPlace[] {
  const byKey = new Map<string, WeatherPlace>();
  for (const page of layout.pages) {
    for (const widget of page.widgets) {
      if (widget.type !== "weather") continue;
      const { place } = readWeatherConfig(widget.config, "c");
      if (place && !byKey.has(place.key)) byKey.set(place.key, place);
    }
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}

// ── Readings (the source's value) ────────────────────────────────────────────

export interface WeatherHour {
  /** The hour, in the place's wall-clock ms. */
  t: number;
  tempC: number;
  code: number;
}

export interface WeatherReading {
  /** When it was read (ms): the stale line's "from 08:40". */
  at: number;
  /** The place's offset from UTC, seconds. */
  offsetSec: number;
  tempC: number;
  code: number;
  isDay: boolean;
  /** Today's high and low, °C. */
  highC: number;
  lowC: number;
  /** Today's sunrise and sunset in the place's wall-clock ms; null with no sun (polar). */
  sunrise: number | null;
  sunset: number | null;
  /** Today's and tomorrow's hours. */
  hours: WeatherHour[];
}

export interface WeatherEntry {
  /** The last good reading, kept when a later read fails. */
  reading: WeatherReading | null;
  /** When the last read failed (ms); null after a good one. */
  failedAt: number | null;
}

/** The weather source's value: one entry per place key. */
export type WeatherReadings = Readonly<Record<string, WeatherEntry>>;

/** A good reading this young isn't read again (a task write, a refocus): open-meteo updates hourly. */
export const WEATHER_MIN_AGE_MS = 10 * 60 * 1000;
/** Home reads the weather again this often while a Weather tile is on it. */
export const WEATHER_REFRESH_MS = 15 * 60 * 1000;

/** Whether a place needs reading: never read, a failed read (Try again), or old enough. */
export function needsRead(entry: WeatherEntry | undefined, now: number): boolean {
  if (!entry?.reading || entry.failedAt !== null) return true;
  return now - entry.reading.at >= WEATHER_MIN_AGE_MS;
}

export type WeatherStatus =
  | { state: "unset" }
  | { state: "loading" }
  | { state: "error" }
  | {
      state: "ready";
      reading: WeatherReading;
      /** When the reading shown was read, when a later read failed; else null. */
      staleFrom: number | null;
    };

/** What one tile shows: its place's entry, never another tile's. */
export function weatherStatus(
  place: WeatherPlace | null,
  readings: WeatherReadings,
): WeatherStatus {
  if (!place) return { state: "unset" };
  const entry = readings[place.key];
  if (!entry) return { state: "loading" };
  if (!entry.reading) return entry.failedAt !== null ? { state: "error" } : { state: "loading" };
  return {
    state: "ready",
    reading: entry.reading,
    staleFrom: entry.failedAt !== null ? entry.reading.at : null,
  };
}

// ── Time at the place ────────────────────────────────────────────────────────

/** Now in the place's wall-clock ms. */
export function placeNow(reading: WeatherReading, now: number): number {
  return now + reading.offsetSec * 1000;
}

/** "2026-12-14T07:39" (open-meteo's local time) → wall-clock ms; null if it isn't one. */
export function parseWallTime(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(text);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** A wall-clock time as the clock shows it: "07:39", or "7:39" on a 12-hour clock (no AM/PM, as Clock). */
export function wallTime(wall: number, hour12: boolean): string {
  const d = new Date(wall);
  const h = d.getUTCHours();
  const hour = hour12 ? String(h % 12 || 12) : pad2(h);
  return `${hour}:${pad2(d.getUTCMinutes())}`;
}

/** An hour's label under Chart: "14", or "2" on a 12-hour clock. */
export function wallHour(wall: number, hour12: boolean): string {
  const h = new Date(wall).getUTCHours();
  return hour12 ? String(h % 12 || 12) : pad2(h);
}

const HOUR_MS = 60 * 60 * 1000;

/** The hours from the current one on, `count` of them (Chart's line). */
export function upcomingHours(reading: WeatherReading, now: number, count: number): WeatherHour[] {
  const hourStart = Math.floor(placeNow(reading, now) / HOUR_MS) * HOUR_MS;
  const from = reading.hours.findIndex((h) => h.t >= hourStart);
  return from < 0 ? [] : reading.hours.slice(from, from + count);
}

/** How far ahead the "what changes next" line looks. */
const NEXT_HOURS = 12;

/** "Rain from 19:00" when it starts in the next 12 hours, "Dry from 15:00" when it stops; else null. */
export function nextChange(reading: WeatherReading, now: number, hour12: boolean): string | null {
  const wet = isWet(reading.code);
  const ahead = upcomingHours(reading, now, NEXT_HOURS + 1).slice(1);
  const change = ahead.find((h) => isWet(h.code) !== wet);
  if (!change) return null;
  const word = wet ? "Dry" : weatherLabel(change.code);
  return `${word} from ${wallTime(change.t, hour12)}`;
}

export type SkyPhase = "day" | "before" | "after" | "polarNight" | "midnightSun";

export interface SkyState {
  phase: SkyPhase;
  /** The sun's way across the arc, 0 at sunrise to 1 at sunset. */
  progress: number;
}

/** Where the sun is (Sky): up and how far along, before sunrise, after sunset, or no sun today. */
export function skyState(reading: WeatherReading, now: number): SkyState {
  const { sunrise, sunset } = reading;
  if (sunrise === null || sunset === null || sunset <= sunrise) {
    return reading.isDay
      ? { phase: "midnightSun", progress: 0.5 }
      : { phase: "polarNight", progress: 0 };
  }
  const t = placeNow(reading, now);
  if (t < sunrise) return { phase: "before", progress: 0 };
  if (t > sunset) return { phase: "after", progress: 1 };
  return { phase: "day", progress: (t - sunrise) / (sunset - sunrise) };
}

/** Sky's caption beside the temperature: the sky in words while the sun is up. */
export function skyCaption(reading: WeatherReading, sky: SkyState): string {
  if (sky.phase === "before") return "Before sunrise";
  if (sky.phase === "after") return "After sunset";
  if (sky.phase === "polarNight") return "Polar night";
  return weatherLabel(reading.code);
}

// ── Layouts (studio `weatherW`), from the room inside the tile, px ───────────

export interface Room {
  width: number;
  height: number;
}

/** A face caption's line (12 px on 16) and its 2 px gap: the studio's 20 px a line. */
export const CAPTION_LINE = 20;
/** The icon beside the number at 1×1 (22 px and its gap). */
const ICON_ROOM = 30;
/** Number goes side by side from this wide inside. */
export const NUMBER_WIDE_MIN = 300;

export interface NumberLayout {
  /** The number and the place, the sky in words beside them. */
  wide: boolean;
  /** Caption lines under the number (stacked): the sky, High and low, the place. */
  lines: number;
  /** The box the number fits in. */
  numberWidth: number;
  numberHeight: number;
}

/** Number: the temperature as large as fits, the sky in words under it or beside it. */
export function numberLayout(room: Room): NumberLayout {
  const wide = room.width >= NUMBER_WIDE_MIN;
  const lines = wide ? 1 : room.height >= 150 ? 3 : room.height >= 120 ? 2 : 1;
  return {
    wide,
    lines,
    numberWidth: wide ? room.width * 0.45 : room.width - ICON_ROOM,
    numberHeight: room.height - lines * CAPTION_LINE - 8,
  };
}

/** Number's caption lines when stacked: the stale line takes the last (never the first). */
export function numberCaptions(lines: readonly string[], shown: number, stale: boolean): string[] {
  return stale ? lines.slice(0, Math.max(1, shown - 1)) : lines.slice(0, shown);
}

/** The head row over Sky and Chart: the temperature and a caption. */
export const FACE_HEAD = 26;
/** The line under Sky and Chart (sunrise and sunset, the hours, or the stale line). */
const FOOT_LINE = 16;

export interface SkyLayout {
  /** Sunrise and sunset under the arc (from 180 px wide). */
  labels: boolean;
  /** The arc's drawing, px. */
  width: number;
  height: number;
}

/** Sky: the sun's arc between the head and its foot line (the stale line takes the labels' place). */
export function skyLayout(room: Room, stale: boolean): SkyLayout {
  const labels = room.width >= 180 && !stale;
  const foot = labels || stale ? FOOT_LINE : 0;
  return {
    labels,
    width: room.width,
    height: Math.max(24, room.height - FACE_HEAD - foot),
  };
}

export interface ChartLayout {
  /** The current hour and the next 6 or 12. */
  points: 7 | 13;
  /** "Next 12 hours", or "12 h" when narrow. */
  longCaption: boolean;
  /** The hours under the line (from 110 px tall). */
  hourLabels: boolean;
  /** Each labelled hour's temperature over the line (with the hours, on a 60 px line). */
  values: boolean;
  /** The line's drawing, without its hour labels, px. */
  width: number;
  height: number;
}

/** The hour labels' row under Chart's line. */
export const CHART_LABELS = 16;

/** Chart: the next hours as a line. */
export function chartLayout(room: Room, stale: boolean): ChartLayout {
  const hourLabels = room.height >= 110;
  const height = Math.max(
    24,
    room.height - FACE_HEAD - (hourLabels ? CHART_LABELS : 0) - (stale ? FOOT_LINE : 0),
  );
  return {
    points: room.width >= 200 ? 13 : 7,
    longCaption: room.width >= 180,
    hourLabels,
    values: hourLabels && height >= 60,
    width: room.width,
    height,
  };
}

/** The hours Chart labels: every fourth of 13, every third of 7. */
export function chartTicks(points: number): number[] {
  return points === 13 ? [0, 4, 8, 12] : [0, 3, 6];
}

/** Under this wide inside, the stale line says the time alone ("08:40"). */
export const STALE_FULL_MIN = 170;
/** Under this wide inside, Set up and Try again leave the tile (it still expands to its settings). */
export const STATE_BUTTON_MIN = 160;

/** The tile's own words (studio `weatherW`), checked by the copy rule. */
export const WEATHER_COPY = {
  unset: "Pick a place",
  error: "Couldn't load the weather",
  retry: "Try again",
  offlineFrom: "Offline, from",
  updated: "Updated",
} as const;

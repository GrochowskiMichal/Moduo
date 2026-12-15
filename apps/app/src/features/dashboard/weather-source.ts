// HW-41 — the Weather source's read (spec assumption 5: Weather becomes a
// source, so it keeps its last value). The Home data context imports this on
// demand, inside the source's fetcher, so none of it is on first load.
//
// One read per place on Home. A place read well within WEATHER_MIN_AGE_MS is
// kept as it is (Home re-reads its sources on every task write and refocus);
// a failed read keeps the place's last good reading and marks when it failed,
// so each tile shows its own place's state: never loaded (Try again), kept
// from earlier (stale), or fresh.

import { parseOrError } from "@contracts/errors";
import { openMeteoForecastSchema } from "@contracts/rows";

import {
  forecastUrl,
  needsRead,
  parseWallTime,
  type WeatherEntry,
  type WeatherHour,
  type WeatherPlace,
  type WeatherReading,
  type WeatherReadings,
} from "./weather";

/** open-meteo's answer → a reading; null when it lacks the current sky. */
export function parseForecast(data: unknown, at: number): WeatherReading | null {
  const parsed = parseOrError(openMeteoForecastSchema, data);
  if (!parsed.success) return null;
  const { current, hourly, daily, utc_offset_seconds: offsetSec = 0 } = parsed.data;
  if (!current || typeof current.temperature_2m !== "number") return null;
  const tempC = current.temperature_2m;
  const code = current.weather_code ?? 0;

  const hours: WeatherHour[] = [];
  const times = hourly?.time ?? [];
  for (let i = 0; i < times.length; i++) {
    const t = parseWallTime(times[i] ?? "");
    const temp = hourly?.temperature_2m?.[i];
    if (t === null || typeof temp !== "number") continue;
    hours.push({ t, tempC: temp, code: hourly?.weather_code?.[i] ?? code });
  }

  const high = daily?.temperature_2m_max?.[0];
  const low = daily?.temperature_2m_min?.[0];
  const rise = daily?.sunrise?.[0];
  const set = daily?.sunset?.[0];
  return {
    at,
    offsetSec,
    tempC,
    code,
    isDay: current.is_day !== 0,
    highC: typeof high === "number" ? high : tempC,
    lowC: typeof low === "number" ? low : tempC,
    sunrise: typeof rise === "string" ? parseWallTime(rise) : null,
    sunset: typeof set === "string" ? parseWallTime(set) : null,
    hours,
  };
}

type Fetch = (url: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

async function readPlace(place: WeatherPlace, now: number, get: Fetch): Promise<WeatherReading> {
  const res = await get(forecastUrl(place.lat, place.lon));
  if (!res.ok) throw new Error("weather: the forecast answered with an error");
  const reading = parseForecast(await res.json(), now);
  if (!reading) throw new Error("weather: the forecast had no current sky");
  return reading;
}

/**
 * The places' readings: kept when young, read when not, the last good one
 * kept (with `failedAt`) when a read fails. Never rejects: a failure is the
 * place's own state, not the whole source's.
 */
export async function readWeather(
  places: readonly WeatherPlace[],
  previous: WeatherReadings,
  now: number,
  get: Fetch = (url) => fetch(url),
): Promise<WeatherReadings> {
  const entries = await Promise.all(
    places.map(async (place): Promise<[string, WeatherEntry]> => {
      const prev = previous[place.key];
      if (prev && !needsRead(prev, now)) return [place.key, prev];
      try {
        return [place.key, { reading: await readPlace(place, now, get), failedAt: null }];
      } catch {
        return [place.key, { reading: prev?.reading ?? null, failedAt: now }];
      }
    }),
  );
  return Object.fromEntries(entries);
}

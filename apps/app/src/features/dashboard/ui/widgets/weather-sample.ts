// HW-41 — the studio's sample sky (Warsaw, Monday 14 December, 10:40): the
// stories' fixture, and what the face picker's thumbnails draw while the tile
// has no reading of its own yet (unset, or still loading).

import type { WeatherHour, WeatherReading } from "../../weather";

/** 10:40 in Warsaw (09:40 UTC). */
export const SAMPLE_NOW = Date.UTC(2026, 11, 14, 9, 40);
const wall = (h: number, m = 0, day = 14) => Date.UTC(2026, 11, day, h, m);

/** The studio's next hours (4° at 10:00 down to 1° by 22:00), rain from 19:00. */
const TEMPS = [4, 4, 5, 5, 6, 6, 5, 4, 3, 3, 2, 2, 1];

function sampleHours(): WeatherHour[] {
  const hours: WeatherHour[] = [];
  for (let i = 0; i < 48; i++) {
    const t = wall(0) + i * 3_600_000;
    const h = i % 24;
    const fromTen = i - 10;
    const tempC = fromTen >= 0 && fromTen < TEMPS.length ? (TEMPS[fromTen] ?? 1) : h < 10 ? 1 : 0;
    hours.push({ t, tempC, code: i >= 19 && i < 23 ? 61 : 3 });
  }
  return hours;
}

export const SAMPLE_READING: WeatherReading = {
  // Read at 08:40 in Warsaw (07:40 UTC): the stale states' "from 08:40".
  at: Date.UTC(2026, 11, 14, 7, 40),
  offsetSec: 3600,
  tempC: 4,
  code: 3,
  isDay: true,
  highC: 6,
  lowC: 1,
  sunrise: wall(7, 39),
  sunset: wall(15, 24),
  hours: sampleHours(),
};

export const SAMPLE_CITY = "Warsaw, Poland";

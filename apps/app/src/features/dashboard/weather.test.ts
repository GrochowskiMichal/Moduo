// DB-6 → HW-41 — Weather (W45): the request, the config, the per-place
// readings the Home source keeps, and each face's layout (studio `weatherW`).

import { describe, expect, it } from "@rstest/core";

import type { DashboardLayout } from "./engine/types";
import { copyProblems } from "./kit/copy";
import {
  chartLayout,
  defaultTempUnit,
  degrees,
  forecastUrl,
  geocodeUrl,
  needsRead,
  nextChange,
  numberCaptions,
  numberLayout,
  parseWallTime,
  placeKey,
  readWeatherConfig,
  shortCity,
  skyCaption,
  skyLayout,
  skyState,
  upcomingHours,
  wallHour,
  wallTime,
  WEATHER_COPY,
  WEATHER_MIN_AGE_MS,
  weatherIcon,
  weatherLabel,
  weatherPlaces,
  type WeatherReading,
  weatherStatus,
} from "./weather";
import { parseForecast, readWeather, sunTimes } from "./weather-source";

describe("the sun as open-meteo sends it (it never sends null)", () => {
  it("a polar night (the same midnight twice, Tromsø) and a midnight sun (midnight to midnight, McMurdo) read as no sun", () => {
    expect(sunTimes("2026-12-15T00:00", "2026-12-15T00:00")).toEqual({
      sunrise: null,
      sunset: null,
    });
    expect(sunTimes("2026-12-15T00:00", "2026-12-16T00:00")).toEqual({
      sunrise: null,
      sunset: null,
    });
    expect(sunTimes("2026-12-14T07:39", "2026-12-14T15:24")).toEqual({
      sunrise: Date.UTC(2026, 11, 14, 7, 39),
      sunset: Date.UTC(2026, 11, 14, 15, 24),
    });
  });
});

describe("Weather's words keep the copy rule (AC5)", () => {
  it("no middle dot, no emoji, and its states end without a full stop", () => {
    for (const text of Object.values(WEATHER_COPY)) {
      expect(copyProblems(text, { emptyState: true })).toEqual([]);
    }
  });
});

/** Warsaw, Monday 14 December 2026 at 10:40 (09:40 UTC), as the studio's sample. */
const NOW = Date.UTC(2026, 11, 14, 9, 40);
const wall = (h: number, m = 0, day = 14) => Date.UTC(2026, 11, day, h, m);

/** open-meteo's answer for Warsaw: cloudy, rain from 19:00. */
function forecast(overrides: Record<string, unknown> = {}) {
  const time: string[] = [];
  const temps: number[] = [];
  const codes: number[] = [];
  for (let d = 14; d <= 15; d++) {
    for (let h = 0; h < 24; h++) {
      time.push(`2026-12-${d}T${String(h).padStart(2, "0")}:00`);
      temps.push(h < 10 ? 2 : h < 16 ? 5 : 3);
      codes.push(d === 14 && h >= 19 && h < 23 ? 61 : 3);
    }
  }
  return {
    utc_offset_seconds: 3600,
    timezone: "Europe/Warsaw",
    current: { time: "2026-12-14T10:30", temperature_2m: 4.3, weather_code: 3, is_day: 1 },
    hourly: { time, temperature_2m: temps, weather_code: codes },
    daily: {
      time: ["2026-12-14", "2026-12-15"],
      temperature_2m_max: [6.2, 4],
      temperature_2m_min: [0.8, -1],
      sunrise: ["2026-12-14T07:39", "2026-12-15T07:40"],
      sunset: ["2026-12-14T15:24", "2026-12-15T15:24"],
    },
    ...overrides,
  };
}

function reading(overrides: Partial<WeatherReading> = {}): WeatherReading {
  const parsed = parseForecast(forecast(), NOW);
  if (!parsed) throw new Error("the sample should parse");
  return { ...parsed, ...overrides };
}

describe("weatherLabel", () => {
  it("maps representative WMO codes", () => {
    expect(weatherLabel(0)).toBe("Clear");
    expect(weatherLabel(3)).toBe("Overcast");
    expect(weatherLabel(61)).toBe("Rain");
    expect(weatherLabel(71)).toBe("Snow");
    expect(weatherLabel(95)).toBe("Thunderstorm");
  });
});

describe("weatherIcon (drawn icons, never emoji)", () => {
  it("is day/night aware for clear and partly cloudy skies", () => {
    expect(weatherIcon(0, true)).toBe("sun");
    expect(weatherIcon(0, false)).toBe("moon");
    expect(weatherIcon(2, true)).toBe("cloudSun");
    expect(weatherIcon(2, false)).toBe("cloudMoon");
  });
  it("maps cloud, fog, rain, snow and storms", () => {
    expect(weatherIcon(3, true)).toBe("cloud");
    expect(weatherIcon(45, true)).toBe("fog");
    expect(weatherIcon(53, true)).toBe("drizzle");
    expect(weatherIcon(61, true)).toBe("rain");
    expect(weatherIcon(81, false)).toBe("rain");
    expect(weatherIcon(73, true)).toBe("snow");
    expect(weatherIcon(95, true)).toBe("storm");
  });
});

describe("endpoint builders", () => {
  it("asks for now, the hours, the day's high and low, and sunrise and sunset, in the place's time", () => {
    const url = new URL(forecastUrl(52.23, 21.01));
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(url.searchParams.get("latitude")).toBe("52.23");
    expect(url.searchParams.get("longitude")).toBe("21.01");
    expect(url.searchParams.get("current")).toBe("temperature_2m,weather_code,is_day");
    expect(url.searchParams.get("hourly")).toBe("temperature_2m,weather_code");
    expect(url.searchParams.get("daily")).toBe(
      "temperature_2m_max,temperature_2m_min,sunrise,sunset",
    );
    expect(url.searchParams.get("timezone")).toBe("auto");
    expect(url.searchParams.get("forecast_days")).toBe("2");
    // No key: open-meteo is free.
    expect(url.searchParams.has("apikey")).toBe(false);
  });
  it("url-encodes the geocode query", () => {
    expect(geocodeUrl("São Paulo")).toContain("name=S%C3%A3o%20Paulo");
  });
});

describe("units (°C or °F, a setting)", () => {
  it("converts and rounds, never -0", () => {
    expect(degrees(4.3, "c")).toBe("4°");
    expect(degrees(4.3, "f")).toBe("40°");
    expect(degrees(-0.2, "c")).toBe("0°");
    expect(degrees(-27.8, "c")).toBe("-28°");
    expect(degrees(40, "f")).toBe("104°");
  });
  it("defaults to °F where the locale reads it", () => {
    expect(defaultTempUnit("en-US")).toBe("f");
    expect(defaultTempUnit("en")).toBe("f");
    expect(defaultTempUnit("en-GB")).toBe("c");
    expect(defaultTempUnit("pl-PL")).toBe("c");
    expect(defaultTempUnit(undefined)).toBe("c");
    expect(defaultTempUnit("not a locale")).toBe("c");
  });
});

describe("config and places", () => {
  it("reads the place and units, with the fallback unit", () => {
    const set = readWeatherConfig(
      { weatherCity: "Warsaw, Poland", weatherLat: 52.2297, weatherLon: 21.0122 },
      "c",
    );
    expect(set.place).toEqual({ key: "52.23,21.01", lat: 52.2297, lon: 21.0122 });
    expect(set.units).toBe("c");
    expect(readWeatherConfig({ units: "f" }, "c")).toEqual({ city: "", place: null, units: "f" });
    expect(readWeatherConfig({ units: "kelvin" }, "f").units).toBe("f");
    expect(readWeatherConfig({ weatherLat: "52", weatherLon: 21 }, "c").place).toBeNull();
  });
  it("names the city alone", () => {
    expect(shortCity("Warsaw, Poland")).toBe("Warsaw");
    expect(shortCity("Reykjavík")).toBe("Reykjavík");
    expect(shortCity("")).toBe("");
  });
  it("lists every Weather tile's place once, across pages", () => {
    const w = (id: string, config: Record<string, unknown>, type = "weather") =>
      ({ id, type, size: "2x1", x: 0, y: 0, config }) as DashboardLayout["pages"][0]["widgets"][0];
    const layout: DashboardLayout = {
      version: 2,
      pages: [
        {
          id: "p1",
          widgets: [
            w("a", { weatherLat: 52.2297, weatherLon: 21.0122 }),
            w("b", { weatherLat: 35.68, weatherLon: 139.69 }),
            w("c", {}),
            w("d", { weatherLat: 1, weatherLon: 2 }, "clock"),
          ],
        },
        { id: "p2", widgets: [w("e", { weatherLat: 52.23, weatherLon: 21.01 })] },
      ],
    } as DashboardLayout;
    expect(weatherPlaces(layout).map((p) => p.key)).toEqual([
      placeKey(35.68, 139.69),
      "52.23,21.01",
    ]);
  });
});

describe("parseForecast", () => {
  it("keeps now, today's high and low, sunrise and sunset, and the hours, in the place's wall clock", () => {
    const r = reading();
    expect(r.at).toBe(NOW);
    expect(r.offsetSec).toBe(3600);
    expect(r.tempC).toBe(4.3);
    expect(r.code).toBe(3);
    expect(r.isDay).toBe(true);
    expect([r.highC, r.lowC]).toEqual([6.2, 0.8]);
    expect(r.sunrise).toBe(wall(7, 39));
    expect(r.sunset).toBe(wall(15, 24));
    expect(r.hours).toHaveLength(48);
    expect(r.hours[10]).toEqual({ t: wall(10), tempC: 5, code: 3 });
  });
  it("is null without a current sky, and has no sun when open-meteo gives none (polar)", () => {
    expect(parseForecast(forecast({ current: undefined }), NOW)).toBeNull();
    expect(parseForecast({ nonsense: true }, NOW)).toBeNull();
    const polar = parseForecast(
      forecast({ daily: { temperature_2m_max: [-10], temperature_2m_min: [-15] } }),
      NOW,
    );
    expect(polar?.sunrise).toBeNull();
    expect(polar?.sunset).toBeNull();
  });
  it("skips hours open-meteo has no value for", () => {
    const f = forecast();
    (f.hourly.temperature_2m as Array<number | null>)[0] = null;
    expect(parseForecast(f, NOW)?.hours).toHaveLength(47);
  });
});

describe("readWeather (the source keeps each place's last value)", () => {
  const WARSAW = { key: "52.23,21.01", lat: 52.23, lon: 21.01 };
  const TOKYO = { key: "35.68,139.69", lat: 35.68, lon: 139.69 };
  const ok = () => Promise.resolve({ ok: true, json: () => Promise.resolve(forecast()) });
  const down = () => Promise.reject(new Error("offline"));

  it("reads each place", async () => {
    const urls: string[] = [];
    const out = await readWeather([WARSAW, TOKYO], {}, NOW, (url) => {
      urls.push(url);
      return ok();
    });
    expect(urls).toHaveLength(2);
    expect(out[WARSAW.key]?.reading?.tempC).toBe(4.3);
    expect(out[WARSAW.key]?.failedAt).toBeNull();
  });

  it("a failed read keeps the last good reading and says when it failed; a first failure has none", async () => {
    const first = await readWeather([WARSAW], {}, NOW, ok);
    const later = NOW + WEATHER_MIN_AGE_MS + 1;
    const out = await readWeather([WARSAW, TOKYO], first, later, down);
    expect(out[WARSAW.key]).toEqual({ reading: first[WARSAW.key]?.reading, failedAt: later });
    expect(out[TOKYO.key]).toEqual({ reading: null, failedAt: later });
  });

  it("an answer without a current sky, or an error status, is a failure", async () => {
    const empty = await readWeather([WARSAW], {}, NOW, () =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    );
    expect(empty[WARSAW.key]).toEqual({ reading: null, failedAt: NOW });
    const status = await readWeather([WARSAW], {}, NOW, () =>
      Promise.resolve({ ok: false, json: () => Promise.resolve(forecast()) }),
    );
    expect(status[WARSAW.key]?.failedAt).toBe(NOW);
  });

  it("keeps a young reading without a read; reads an old one, and a failed one again (Try again)", async () => {
    const first = await readWeather([WARSAW], {}, NOW, ok);
    let calls = 0;
    const count = () => {
      calls += 1;
      return ok();
    };
    const soon = await readWeather([WARSAW], first, NOW + 60_000, count);
    expect(calls).toBe(0);
    expect(soon[WARSAW.key]).toBe(first[WARSAW.key]);
    await readWeather([WARSAW], first, NOW + WEATHER_MIN_AGE_MS, count);
    expect(calls).toBe(1);
    const failed = { [WARSAW.key]: { reading: first[WARSAW.key]?.reading ?? null, failedAt: NOW } };
    await readWeather([WARSAW], failed, NOW + 1000, count);
    expect(calls).toBe(2);
  });

  it("drops places no tile shows any more", async () => {
    const first = await readWeather([WARSAW, TOKYO], {}, NOW, ok);
    const out = await readWeather([WARSAW], first, NOW + 1000, ok);
    expect(Object.keys(out)).toEqual([WARSAW.key]);
  });

  it("needsRead: never read, failed, or old", () => {
    expect(needsRead(undefined, NOW)).toBe(true);
    expect(needsRead({ reading: null, failedAt: NOW }, NOW)).toBe(true);
    expect(needsRead({ reading: reading(), failedAt: null }, NOW + 1000)).toBe(false);
    expect(needsRead({ reading: reading(), failedAt: NOW }, NOW + 1000)).toBe(true);
  });
});

describe("weatherStatus (each tile its own place's state)", () => {
  const place = { key: "52.23,21.01", lat: 52.23, lon: 21.01 };
  it("unset, loading, never loaded, fresh, and stale from when it was read", () => {
    const r = reading();
    expect(weatherStatus(null, {})).toEqual({ state: "unset" });
    expect(weatherStatus(place, {})).toEqual({ state: "loading" });
    expect(weatherStatus(place, { [place.key]: { reading: null, failedAt: NOW } })).toEqual({
      state: "error",
    });
    expect(weatherStatus(place, { [place.key]: { reading: r, failedAt: null } })).toEqual({
      state: "ready",
      reading: r,
      staleFrom: null,
    });
    expect(weatherStatus(place, { [place.key]: { reading: r, failedAt: NOW + 5 } })).toEqual({
      state: "ready",
      reading: r,
      staleFrom: r.at,
    });
  });
});

describe("time at the place", () => {
  it("prints wall-clock times in the person's hour cycle, without AM or PM", () => {
    expect(wallTime(wall(7, 39), false)).toBe("07:39");
    expect(wallTime(wall(19, 0), true)).toBe("7:00");
    expect(wallTime(wall(0, 5), true)).toBe("12:05");
    expect(wallHour(wall(14), false)).toBe("14");
    expect(wallHour(wall(14), true)).toBe("2");
    expect(parseWallTime("2026-12-14T07:39")).toBe(wall(7, 39));
    expect(parseWallTime("07:39")).toBeNull();
  });
  it("Chart's hours start at the place's current hour, into tomorrow", () => {
    const r = reading();
    expect(upcomingHours(r, NOW, 13).map((h) => h.t)[0]).toBe(wall(10));
    const evening = Date.UTC(2026, 11, 14, 20, 10); // 21:10 in Warsaw
    const hours = upcomingHours(r, evening, 13);
    expect(hours).toHaveLength(13);
    expect(hours[12]?.t).toBe(wall(9, 0, 15));
  });
  it("says what changes next, within 12 hours", () => {
    const r = reading();
    expect(nextChange(r, NOW, false)).toBe("Rain from 19:00");
    expect(nextChange(r, NOW, true)).toBe("Rain from 7:00");
    const raining = Date.UTC(2026, 11, 14, 19, 30); // 20:30, rain until 23:00
    expect(nextChange({ ...r, code: 61 }, raining, false)).toBe("Dry from 23:00");
    expect(
      nextChange({ ...r, hours: r.hours.map((h) => ({ ...h, code: 3 })) }, NOW, false),
    ).toBeNull();
  });
});

describe("skyState (the Sky face)", () => {
  it("the sun's way across the day, before sunrise and after sunset", () => {
    const r = reading();
    const noon = Date.UTC(2026, 11, 14, 10, 31, 30); // 11:31:30, halfway from 07:39 to 15:24
    expect(skyState(r, noon).phase).toBe("day");
    expect(skyState(r, noon).progress).toBeCloseTo(0.5, 2);
    expect(skyState(r, Date.UTC(2026, 11, 14, 5, 0))).toEqual({ phase: "before", progress: 0 });
    expect(skyState(r, Date.UTC(2026, 11, 14, 19, 10))).toEqual({ phase: "after", progress: 1 });
    expect(skyCaption(r, skyState(r, NOW))).toBe("Overcast");
    expect(skyCaption(r, skyState(r, Date.UTC(2026, 11, 14, 19, 10)))).toBe("After sunset");
    expect(skyCaption(r, skyState(r, Date.UTC(2026, 11, 14, 5, 0)))).toBe("Before sunrise");
  });
  it("no sun: the polar night, or the midnight sun", () => {
    const polar = reading({ sunrise: null, sunset: null, isDay: false });
    expect(skyState(polar, NOW).phase).toBe("polarNight");
    expect(skyCaption(polar, skyState(polar, NOW))).toBe("Polar night");
    expect(skyState({ ...polar, isDay: true }, NOW).phase).toBe("midnightSun");
  });
});

describe("face layouts (studio weatherW)", () => {
  it("Number: stacked with up to three caption lines, side by side from 300 px wide", () => {
    expect(numberLayout({ width: 93, height: 113 })).toMatchObject({ wide: false, lines: 1 });
    expect(numberLayout({ width: 145, height: 125 })).toMatchObject({ wide: false, lines: 2 });
    expect(numberLayout({ width: 145, height: 163 })).toMatchObject({
      wide: false,
      lines: 3,
      numberWidth: 115,
      numberHeight: 163 - 60 - 8,
    });
    expect(numberLayout({ width: 314, height: 155 })).toMatchObject({ wide: true, lines: 1 });
  });
  it("Number: the stale line takes the last caption line, never the only one", () => {
    const lines = ["Overcast", "High 6°, low 1°", "Warsaw"];
    expect(numberCaptions(lines, 3, false)).toEqual(lines);
    expect(numberCaptions(lines, 3, true)).toEqual(lines.slice(0, 2));
    expect(numberCaptions(lines, 1, true)).toEqual(lines.slice(0, 1));
  });
  it("Sky: sunrise and sunset under the arc from 180 px wide, the stale line in their place", () => {
    expect(skyLayout({ width: 145, height: 163 }, false).labels).toBe(false);
    expect(skyLayout({ width: 314, height: 155 }, false).labels).toBe(true);
    expect(skyLayout({ width: 314, height: 155 }, true).labels).toBe(false);
    // The arc never takes the foot line's room.
    expect(skyLayout({ width: 93, height: 113 }, true).height).toBeLessThanOrEqual(113 - 26 - 16);
  });
  it("Chart: 13 points from 200 px wide, the hours from 110 px tall, values from a 60 px line", () => {
    expect(chartLayout({ width: 145, height: 163 }, false)).toMatchObject({
      points: 7,
      longCaption: false,
      hourLabels: true,
    });
    const wide = chartLayout({ width: 314, height: 155 }, false);
    expect(wide).toMatchObject({ points: 13, longCaption: true, hourLabels: true, values: true });
    expect(chartLayout({ width: 93, height: 80 }, false)).toMatchObject({
      hourLabels: false,
      values: false,
    });
  });
});

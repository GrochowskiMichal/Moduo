import { describe, expect, it } from "@rstest/core";

import { dayLight, sunTimes, zoneCoords, zoneMinutes, zoneOffsetMinutes } from "./solar";

const hm = (m: number | null) =>
  m === null
    ? null
    : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Within `tol` minutes of "HH:MM". */
function near(m: number | null, at: string, tol = 3) {
  const [h, mm] = at.split(":").map(Number);
  expect(m, `${hm(m)} vs ${at}`).not.toBeNull();
  expect(Math.abs((m ?? 0) - (h * 60 + mm)), `${hm(m)} vs ${at}`).toBeLessThanOrEqual(tol);
}

// The studio's sample day: Monday 14 December 2026, 10:40 in Warsaw.
const NOW = new Date("2026-12-14T09:40:00Z");

describe("day bands", () => {
  it("matches the published times in the studio's four places", () => {
    // Almanac sunrise and sunset on 14 December 2026. The studio drew round
    // numbers (London 08:03); the face draws the real ones.
    const cases: Array<[string, string, string]> = [
      ["Europe/Warsaw", "07:39", "15:23"],
      ["Europe/London", "07:59", "15:51"],
      ["America/New_York", "07:14", "16:29"],
      ["Asia/Tokyo", "06:43", "16:28"],
    ];
    for (const [zone, rise, set] of cases) {
      const light = dayLight(zone, NOW);
      expect(light?.polar, zone).toBeNull();
      near(light?.rise ?? null, rise);
      near(light?.set ?? null, set);
    }
  });

  it("puts now on the zone's own clock", () => {
    expect(dayLight("Europe/Warsaw", NOW)?.now).toBe(10 * 60 + 40);
    expect(zoneMinutes("Asia/Tokyo", NOW)).toBe(18 * 60 + 40);
    expect(zoneOffsetMinutes("Asia/Kolkata", NOW)).toBe(330);
    expect(zoneOffsetMinutes("America/New_York", NOW)).toBe(-300);
  });

  it("knows the zones zone1970.tab folds into another", () => {
    expect(zoneCoords("Europe/Oslo")).not.toBeNull();
    expect(zoneCoords("Europe/Stockholm")).not.toBeNull();
    near(dayLight("Europe/Stockholm", NOW)?.rise ?? null, "08:41", 4);
  });

  it("has no band for a zone with no place", () => {
    expect(zoneCoords("UTC")).toBeNull();
    expect(sunTimes("UTC", NOW)).toBeNull();
    expect(dayLight("Etc/GMT+3", NOW)).toBeNull();
  });

  it("draws a polar night and a polar day whole", () => {
    expect(dayLight("Arctic/Longyearbyen", NOW)).toMatchObject({
      polar: "night",
      rise: null,
      set: null,
    });
    expect(dayLight("Arctic/Longyearbyen", new Date("2026-06-21T12:00:00Z"))?.polar).toBe("day");
  });

  it("works far from Greenwich, on the zone's own date", () => {
    // Kiritimati is UTC+14: its 14 December starts at 10:00 UTC on the 13th.
    const light = dayLight("Pacific/Kiritimati", new Date("2026-12-13T20:00:00Z"));
    expect(light?.polar).toBeNull();
    // Near the equator, 7.4° west of its zone's meridian: about 12 hours of
    // day around a 12:25 noon.
    near(light?.rise ?? null, "06:24", 5);
    near(light?.set ?? null, "18:25", 5);
  });
});

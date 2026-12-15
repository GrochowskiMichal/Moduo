import { describe, expect, it } from "@rstest/core";

import type { DisplayStep } from "../kit/fit";
import {
  clockPlaces,
  dayLayout,
  dialLayout,
  fitStep,
  numeralsLayout,
  readClockConfig,
  relativeLabel,
  worldLayout,
  zoneCity,
} from "./clock";

const NOW = new Date("2026-12-14T09:40:00Z");

/** A tabular face: each character 0.6 em wide. */
const width = (text: string, step: DisplayStep) => text.length * step * 0.6;

describe("clock config", () => {
  it("keeps up to three places beside here, in order, once each", () => {
    expect(
      readClockConfig({
        timezones: ["Europe/London", "Europe/London", 3, "America/New_York", "Asia/Tokyo", "X/Y"],
      }),
    ).toEqual({ zones: ["Europe/London", "America/New_York", "Asia/Tokyo"], seconds: false });
  });

  it("has the second hand off unless it was turned on", () => {
    expect(readClockConfig({}).seconds).toBe(false);
    expect(readClockConfig({ seconds: true }).seconds).toBe(true);
  });
});

describe("clock places", () => {
  it("names a place by its city", () => {
    expect(zoneCity("America/New_York")).toBe("New York");
    expect(zoneCity("UTC")).toBe("UTC");
  });

  it("says how far each place is from here, half hours included", () => {
    expect(relativeLabel(-60)).toBe("1 h behind");
    expect(relativeLabel(480)).toBe("8 h ahead");
    expect(relativeLabel(270)).toBe("4 h 30 min ahead");
    expect(relativeLabel(-30)).toBe("30 min behind");
  });

  it("lists here first, then the places the studio draws", () => {
    const places = clockPlaces(
      "Europe/Warsaw",
      ["Europe/London", "America/New_York", "Asia/Tokyo"],
      NOW,
    );
    expect(places.map((p) => [p.city, p.relative])).toEqual([
      ["Warsaw", "Here"],
      ["London", "1 h behind"],
      ["New York", "6 h behind"],
      ["Tokyo", "8 h ahead"],
    ]);
    expect(places.map((p) => p.here)).toEqual([true, false, false, false]);
  });

  it("doesn't list here twice", () => {
    expect(clockPlaces("Europe/Warsaw", ["Europe/Warsaw"], NOW)).toHaveLength(1);
  });
});

describe("clock faces", () => {
  it("fits a number at the largest step, or 0 when 32 doesn't fit", () => {
    expect(fitStep(width, "10:40", 400, 200)).toBe(120);
    expect(fitStep(width, "10:40", 200, 200)).toBe(64);
    expect(fitStep(width, "10:40", 200, 40)).toBe(32);
    expect(fitStep(width, "10:40", 60, 200)).toBe(0);
  });

  it("Numerals: one line with the date in a wide tile", () => {
    expect(numeralsLayout({ width: 314, height: 140 }, width, "10:40")).toEqual({
      lines: "line",
      withDate: true,
      step: 88,
    });
  });

  it("Numerals: drops the date when that buys a step", () => {
    expect(numeralsLayout({ width: 314, height: 109 }, width, "10:40")).toEqual({
      lines: "line",
      withDate: false,
      step: 88,
    });
  });

  it("Numerals: hours over minutes when that's the bigger number", () => {
    // A 1×1 in the smallest window: 93 × 113 inside.
    expect(numeralsLayout({ width: 93, height: 113 }, width, "10:40")).toEqual({
      lines: "stack",
      withDate: false,
      step: 48,
    });
  });

  it("Dial: ticks, numerals and a label by size; wide rooms put the time beside it", () => {
    const tall = dialLayout({ width: 314, height: 350 });
    expect(tall).toMatchObject({ wide: false, size: 314, label: "placeAndDate" });
    expect(tall.minuteTicks && tall.numerals).toBe(true);
    const wide = dialLayout({ width: 314, height: 131 });
    expect(wide).toMatchObject({ wide: true, size: 131, beside: true, longDate: true });
    expect(dialLayout({ width: 93, height: 113 })).toMatchObject({ size: 93, label: "none" });
    expect(dialLayout({ width: 141, height: 175 })).toMatchObject({ size: 141, label: "place" });
  });

  it("Day: a taller band and hour labels with room", () => {
    expect(dayLayout({ width: 314, height: 350 })).toMatchObject({ bandHeight: 28, labels: true });
    expect(dayLayout({ width: 93, height: 113 })).toMatchObject({ bandHeight: 12, labels: false });
  });

  it("World: up to four places at 2×2, fewer when the room or the places run out", () => {
    expect(worldLayout({ width: 314, height: 350 }, 4, true)).toMatchObject({
      count: 4,
      bands: true,
      relative: true,
      timeStep: 32,
    });
    expect(worldLayout({ width: 314, height: 131 }, 4, false)).toMatchObject({ count: 3 });
    expect(worldLayout({ width: 93, height: 113 }, 4, false)).toMatchObject({
      narrow: true,
      count: 2,
    });
    expect(worldLayout({ width: 314, height: 350 }, 2, true).count).toBe(2);
  });
});

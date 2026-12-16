// HW-44 — W12 Soundspace's rows on Home (studio-group4.js `soundW`).

import { describe, expect, it } from "@rstest/core";

import { BINAURAL_BEATS } from "./catalog";
import { mixChoices, mixLabel, sleepLabel, soundRows, soundStatus } from "./home";
import { EMPTY_SCENE, sceneFromMix } from "./model";

const clock = (ms: number) => {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

describe("soundRows", () => {
  it("lists the placed sounds in order with their level, then the binaural beat", () => {
    const scene = sceneFromMix("rainy", 0.7);
    const rows = soundRows(scene);
    expect(rows.map((r) => r.name)).toEqual([
      "Rain on window",
      "Fireplace",
      "Brown noise",
      "Alpha 10 Hz",
    ]);
    expect(rows[0]).toMatchObject({ key: "window", level: 60, on: true });
    expect(rows.at(-1)).toMatchObject({ key: "binaural", level: 35 });
  });

  it("is empty for an empty space", () => {
    expect(soundRows(EMPTY_SCENE)).toEqual([]);
  });

  it("no sound's name carries a middle dot", () => {
    for (const beat of BINAURAL_BEATS) expect(beat.name).not.toContain("·");
  });
});

describe("the head", () => {
  it("names a ready-made mix, else My space", () => {
    expect(mixLabel(sceneFromMix("cabin", 0.7))).toBe("Cabin night");
    expect(mixLabel(EMPTY_SCENE)).toBe("My space");
  });

  it("says View only, Paused, Playing, and when the timer stops it when there's room", () => {
    const base = { canWrite: true, sleepEndsAt: null, width: 300, clock };
    const at = new Date(2026, 11, 14, 12, 10).getTime();
    expect(soundStatus({ ...base, playing: true, canWrite: false })).toBe("View only");
    expect(soundStatus({ ...base, playing: false })).toBe("Paused");
    expect(soundStatus({ ...base, playing: true })).toBe("Playing");
    expect(soundStatus({ ...base, playing: true, sleepEndsAt: at })).toBe(
      "Playing, stops at 12:10",
    );
    expect(soundStatus({ ...base, playing: true, sleepEndsAt: at, width: 220 })).toBe("Playing");
  });
});

describe("mixChoices and the timer", () => {
  it("marks the loaded mix", () => {
    const choices = mixChoices(sceneFromMix("city", 0.7));
    expect(choices.map((c) => c.name)).toEqual([
      "Rainy study",
      "Cabin night",
      "City at 2am",
      "Deep work",
    ]);
    expect(choices.filter((c) => c.on).map((c) => c.id)).toEqual(["city"]);
  });

  it("words the sleep choices", () => {
    expect(sleepLabel(0)).toBe("Off");
    expect(sleepLabel(25)).toBe("25 min");
  });
});

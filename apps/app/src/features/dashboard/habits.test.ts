// DB-7 AC7 (habits) — the pure habit logic: date math, toggling, streaks.

import { describe, expect, it } from "@rstest/core";

import type { HabitRow } from "@/lib/runtime.types";

import {
  addDays,
  computeStreak,
  dayLetter,
  isChecked,
  nextPosition,
  recentDayLetters,
  recentDays,
  shapeHabits,
  sortHabits,
  streakLabel,
  toggleCheck,
} from "./habits";

describe("addDays", () => {
  it("shifts a date key, rolling months/years", () => {
    expect(addDays("2026-07-09", 1)).toBe("2026-07-10");
    expect(addDays("2026-07-09", -1)).toBe("2026-07-08");
    expect(addDays("2026-07-31", 1)).toBe("2026-08-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });
});

describe("toggleCheck", () => {
  it("adds a missing date and removes a present one, staying sorted + de-duped", () => {
    expect(toggleCheck([], "2026-07-09")).toEqual(["2026-07-09"]);
    expect(toggleCheck(["2026-07-09"], "2026-07-09")).toEqual([]);
    expect(toggleCheck(["2026-07-10"], "2026-07-09")).toEqual(["2026-07-09", "2026-07-10"]);
    expect(toggleCheck(["2026-07-09", "2026-07-09"], "2026-07-10")).toEqual([
      "2026-07-09",
      "2026-07-10",
    ]);
  });
});

describe("isChecked", () => {
  it("reports membership", () => {
    expect(isChecked(["2026-07-09"], "2026-07-09")).toBe(true);
    expect(isChecked(["2026-07-09"], "2026-07-08")).toBe(false);
  });
});

describe("computeStreak", () => {
  const today = "2026-07-09";

  it("is 0 when neither today nor yesterday is checked", () => {
    expect(computeStreak([], today)).toBe(0);
    expect(computeStreak(["2026-07-01"], today)).toBe(0);
  });

  it("counts consecutive days ending today when today is checked", () => {
    expect(computeStreak(["2026-07-09"], today)).toBe(1);
    expect(computeStreak(["2026-07-07", "2026-07-08", "2026-07-09"], today)).toBe(3);
  });

  it("counts back from yesterday when today is not yet checked (active streak)", () => {
    expect(computeStreak(["2026-07-07", "2026-07-08"], today)).toBe(2);
  });

  it("stops at the first gap", () => {
    expect(computeStreak(["2026-07-05", "2026-07-08", "2026-07-09"], today)).toBe(2);
  });
});

describe("recentDays", () => {
  it("returns the last n keys ending today, oldest→newest", () => {
    expect(recentDays("2026-07-09", 3)).toEqual(["2026-07-07", "2026-07-08", "2026-07-09"]);
  });
});

describe("sortHabits + nextPosition", () => {
  const h = (id: string, position: string, createdAt = "2026-01-01") => ({
    id,
    workspaceId: "w",
    name: id,
    emoji: "",
    position,
    checks: [],
    createdAt,
    updatedAt: createdAt,
  });

  it("sorts by position then creation", () => {
    expect(sortHabits([h("b", "a0002"), h("a", "a0001")]).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("nextPosition is collision-free after a removal (max+1, not count)", () => {
    const habits = [h("a", "a0000"), h("c", "a0002")]; // a0001 was removed
    const pos = nextPosition(habits);
    expect(pos).toBe("a0003");
    expect(habits.some((x) => x.position === pos)).toBe(false);
  });

  it("nextPosition starts at a0000 for an empty/legacy set", () => {
    expect(nextPosition([])).toBe("a0000");
    expect(nextPosition([h("a", "")])).toBe("a0000");
  });
});

// HW-44 — W47 Habits' rows (studio-group4.js `habitsW`, `expanded4`).
describe("shapeHabits", () => {
  const today = "2026-12-14"; // a Monday
  const row = (id: string, position: string, checks: string[], emoji = ""): HabitRow => ({
    id,
    workspaceId: "w",
    name: `Habit ${id}`,
    emoji,
    position,
    checks,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  });

  it("shapes each habit in order: ticked today, the streak, six days before today, four weeks", () => {
    const habits = [
      row("b", "a0001", ["2026-12-12", "2026-12-13"]),
      row("a", "a0000", ["2026-12-08", "2026-12-13", "2026-12-14"], "🎯"),
    ];
    const out = shapeHabits(habits, today);
    expect(out.map((x) => x.id)).toEqual(["a", "b"]);
    expect(out[0]).toMatchObject({ id: "a", name: "Habit a", done: true, streak: 2 });
    // Tue 8 … Sun 13, oldest first; today has the ring, not a dot.
    expect(out[0]!.recent).toEqual([true, false, false, false, false, true]);
    expect(out[0]!.weeks).toHaveLength(28);
    expect(out[0]!.weeks.at(-1)).toBe(true);
    expect(out[0]!.weeks.at(-7)).toBe(true);
    // Not ticked today: the streak still counts from yesterday.
    expect(out[1]).toMatchObject({ done: false, streak: 2 });
    // The emoji never reaches the row.
    expect(Object.keys(out[0]!)).not.toContain("emoji");
  });

  it("an unsaved tick wins over the server's checks, and a removed habit is left out", () => {
    const habits = [row("a", "a0000", []), row("b", "a0001", [])];
    const out = shapeHabits(habits, today, {
      checksOf: (habit) => (habit.id === "a" ? [today] : habit.checks),
      hidden: new Set(["b"]),
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "a", done: true, streak: 1 });
  });
});

describe("streakLabel", () => {
  it("says days wide, a number narrow, nothing (or None in the box) without a streak", () => {
    expect(streakLabel(9, "wide")).toBe("9 days");
    expect(streakLabel(1, "wide")).toBe("1 day");
    expect(streakLabel(12, "narrow")).toBe("12");
    expect(streakLabel(0, "wide")).toBe("");
    expect(streakLabel(0, "narrow")).toBe("");
    expect(streakLabel(0, "expanded")).toBe("None");
    expect(streakLabel(4, "expanded")).toBe("4 days");
  });
});

describe("day letters", () => {
  it("names the six days before today from the real dates", () => {
    expect(dayLetter("2026-12-14")).toBe("M");
    expect(recentDayLetters("2026-12-14")).toEqual(["T", "W", "T", "F", "S", "S"]);
  });
});

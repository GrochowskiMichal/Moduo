import { describe, expect, it } from "@rstest/core";

import type { PersonNow } from "@/lib/statuses/model";

import { teamNow, teamNowText } from "./now-line";

const NOW = new Date("2026-10-13T12:00:00Z");

function person(extra: Partial<PersonNow> = {}): PersonNow {
  return {
    userId: "p",
    status: null,
    dnd: false,
    focusing: false,
    focusUntil: null,
    focusTaskId: null,
    focusTaskTitle: null,
    ...extra,
  };
}

describe("the Team widget's now line (AC11.6, CH70)", () => {
  it("says Active, Away, Focusing or the status, and nothing for someone with nothing to say", () => {
    expect(teamNowText(undefined, "reachable", NOW)).toBe("Active");
    expect(teamNowText(undefined, "away", NOW)).toBe("Away");
    expect(teamNowText(undefined, "offline", NOW)).toBe("");
    expect(
      teamNowText(person({ focusing: true, focusTaskTitle: "Hero v3" }), "focusing", NOW),
    ).toBe("Focusing on Hero v3");
    expect(
      teamNowText(
        person({
          status: {
            emoji: "🌴",
            text: "On vacation",
            dnd: true,
            clearAt: null,
            preset: null,
            setAt: NOW.toISOString(),
          },
          dnd: true,
        }),
        "dnd",
        NOW,
      ),
    ).toContain("On vacation");
  });

  it("a task title shows only when chat_now sent one (its person shares it and the viewer can see it)", () => {
    expect(teamNowText(person({ focusing: true }), "focusing", NOW)).toBe("Focusing");
  });

  it("on Home: no emoji, no comma before until, and the time never gives way (HW-23)", () => {
    const vacation = person({
      status: {
        emoji: "🌴",
        text: "On vacation",
        dnd: true,
        clearAt: "2026-10-20T09:00:00Z",
        preset: "vacation",
        setAt: NOW.toISOString(),
      },
      dnd: true,
    });
    const line = teamNow(vacation, "dnd", NOW);
    expect(line).toEqual({
      text: "On vacation",
      tail: expect.stringMatching(/^until /),
      tone: "away",
    });
    expect(teamNowText(vacation, "dnd", NOW)).not.toContain("🌴");
    expect(teamNowText(vacation, "dnd", NOW)).not.toContain(",");
    const focusing = person({
      focusing: true,
      focusTaskTitle: "Hero v3",
      focusUntil: "2026-10-13T12:30:00Z",
    });
    expect(teamNow(focusing, "focusing", NOW)).toMatchObject({
      text: "Focusing on Hero v3",
      tail: expect.stringMatching(/^until /),
      tone: "busy",
    });
  });

  it("reads busy for Focusing and meetings, away for Away and time off, plain for Active", () => {
    const status = (preset: "meeting" | "sick" | null, dnd = false) =>
      person({
        status: {
          emoji: null,
          text: preset === "meeting" ? "In a meeting" : preset === "sick" ? "Out sick" : "Lunch",
          dnd,
          clearAt: null,
          preset,
          setAt: NOW.toISOString(),
        },
        dnd,
      });
    expect(teamNow(status("meeting"), "reachable", NOW)?.tone).toBe("busy");
    expect(teamNow(status("sick", true), "dnd", NOW)?.tone).toBe("away");
    expect(teamNow(status(null), "reachable", NOW)?.tone).toBe("plain");
    expect(teamNow(undefined, "away", NOW)?.tone).toBe("away");
    expect(teamNow(undefined, "reachable", NOW)?.tone).toBe("plain");
    expect(teamNow(undefined, "offline", NOW)).toBeNull();
  });
});

import { describe, expect, it } from "@rstest/core";

import { scheduledLabel, sendLaterChoices } from "./send-later-times";

const WARSAW = "Europe/Warsaw";
const NY = "America/New_York";

/** The wall clock of an instant in a zone, as "Mon 2026-12-14 09:00". */
function wall(at: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return `${p("weekday")} ${p("year")}-${p("month")}-${p("day")} ${p("hour")}:${p("minute")}`;
}

describe("sendLaterChoices (CF-8, call 14)", () => {
  it("on a Tuesday: Tomorrow 9:00 and Monday 9:00, in the person's zone", () => {
    // Tue 8 Dec 2026, 15:00 in Warsaw (14:00 UTC).
    const now = new Date("2026-12-08T14:00:00Z");
    const choices = sendLaterChoices(now, WARSAW);
    expect(choices.map((c) => c.id)).toEqual(["tomorrow", "monday"]);
    expect(choices.map((c) => c.label)).toEqual(["Tomorrow", "Monday"]);
    expect(wall(choices[0]!.at, WARSAW)).toBe("Wed 2026-12-09 09:00");
    expect(wall(choices[1]!.at, WARSAW)).toBe("Mon 2026-12-14 09:00");
  });

  it("uses the person's zone, not the device's: the same instant is Monday evening in New York", () => {
    // Tue 8 Dec 2026 02:00 UTC is still Monday 21:00 in New York.
    const now = new Date("2026-12-08T02:00:00Z");
    const choices = sendLaterChoices(now, NY);
    expect(wall(choices[0]!.at, NY)).toBe("Tue 2026-12-08 09:00");
    expect(wall(choices[1]!.at, NY)).toBe("Mon 2026-12-14 09:00");
  });

  it("on a Sunday, Tomorrow is Monday: only Tomorrow is offered", () => {
    const now = new Date("2026-12-13T10:00:00Z"); // Sun in Warsaw
    const choices = sendLaterChoices(now, WARSAW);
    expect(choices.map((c) => c.id)).toEqual(["tomorrow"]);
    expect(wall(choices[0]!.at, WARSAW)).toBe("Mon 2026-12-14 09:00");
  });

  it("on a Monday, Monday is next week's", () => {
    const now = new Date("2026-12-14T07:00:00Z"); // Mon 08:00 in Warsaw, before 9:00
    const choices = sendLaterChoices(now, WARSAW);
    expect(wall(choices[0]!.at, WARSAW)).toBe("Tue 2026-12-15 09:00");
    expect(wall(choices[1]!.at, WARSAW)).toBe("Mon 2026-12-21 09:00");
  });

  it("across a DST change, 9:00 stays 9:00 on the wall clock", () => {
    // Sat 28 Mar 2026 in Warsaw; clocks go forward on Sun 29 Mar.
    const now = new Date("2026-03-28T12:00:00Z");
    const choices = sendLaterChoices(now, WARSAW);
    expect(wall(choices[0]!.at, WARSAW)).toBe("Sun 2026-03-29 09:00");
    expect(choices[0]!.at.toISOString()).toBe("2026-03-29T07:00:00.000Z");
    expect(wall(choices[1]!.at, WARSAW)).toBe("Mon 2026-03-30 09:00");
  });
});

describe("scheduledLabel", () => {
  const now = new Date("2026-12-08T14:00:00Z"); // Tue 15:00 in Warsaw

  it("reads today, tomorrow, a weekday within the week, then a date", () => {
    expect(scheduledLabel(new Date("2026-12-08T16:30:00Z"), now, WARSAW, false)).toBe(
      "Sends today 17:30",
    );
    expect(scheduledLabel(new Date("2026-12-09T08:00:00Z"), now, WARSAW, false)).toBe(
      "Sends tomorrow 09:00",
    );
    expect(scheduledLabel(new Date("2026-12-14T08:00:00Z"), now, WARSAW, false)).toBe(
      "Sends Monday 09:00",
    );
    expect(scheduledLabel(new Date("2026-12-24T08:00:00Z"), now, WARSAW, false)).toBe(
      "Sends Dec 24 09:00",
    );
    expect(scheduledLabel(new Date("2027-01-05T08:00:00Z"), now, WARSAW, false)).toBe(
      "Sends Jan 5, 2027 09:00",
    );
  });

  it("follows the 12-hour clock setting", () => {
    expect(scheduledLabel(new Date("2026-12-09T08:00:00Z"), now, WARSAW, true)).toBe(
      "Sends tomorrow 9:00 AM",
    );
  });

  it("never uses a middle dot", () => {
    const label = scheduledLabel(new Date("2026-12-24T08:00:00Z"), now, WARSAW, true);
    expect(label).not.toContain("·");
  });
});

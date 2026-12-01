// A booking link that counts a CalDAV calendar or an ICS feed asks once for
// its password or address, so the server can read it live and keep it synced
// (booking-live-availability). Only then: a link that counts neither never asks.

import { describe, expect, it } from "@rstest/core";

import { calendarsNeedingCredential } from "./caldav-live";

const accounts = [
  { id: "c-1", provider: "caldav", displayLabel: "Work" },
  { id: "c-2", provider: "caldav", displayLabel: "Home" },
  { id: "g-1", provider: "google", displayLabel: "Google" },
  { id: "i-1", provider: "ics", displayLabel: "Holidays" },
  { id: "i-2", provider: "ics", displayLabel: "Team" },
];

describe("calendarsNeedingCredential", () => {
  it("lists the counted CalDAV and ICS calendars the server can't read yet", () => {
    expect(
      calendarsNeedingCredential(
        accounts,
        ["moduo", "c-1", "c-2", "g-1", "i-1", "i-2"],
        new Set(["c-2", "i-2"]),
      ).map((a) => a.id),
    ).toEqual(["c-1", "i-1"]);
  });

  it("asks nothing when the link counts neither", () => {
    expect(calendarsNeedingCredential(accounts, ["moduo", "g-1"], new Set())).toEqual([]);
  });

  it("asks nothing while the server's answer isn't in (null)", () => {
    expect(calendarsNeedingCredential(accounts, ["c-1", "i-1"], null)).toEqual([]);
  });
});

// A booking link that counts a CalDAV calendar asks for its password once, so
// the server can read it live (booking-live-availability). Only then: a link
// that doesn't count one never asks.

import { describe, expect, it } from "@rstest/core";

import { caldavNeedingPassword } from "./caldav-live";

const accounts = [
  { id: "c-1", provider: "caldav", displayLabel: "Work" },
  { id: "c-2", provider: "caldav", displayLabel: "Home" },
  { id: "g-1", provider: "google", displayLabel: "Google" },
  { id: "i-1", provider: "ics", displayLabel: "Holidays" },
];

describe("caldavNeedingPassword", () => {
  it("lists the counted CalDAV calendars the server can't read yet", () => {
    expect(
      caldavNeedingPassword(accounts, ["moduo", "c-1", "c-2", "g-1"], new Set(["c-2"])).map(
        (a) => a.id,
      ),
    ).toEqual(["c-1"]);
  });

  it("asks nothing when the link counts no CalDAV calendar", () => {
    expect(caldavNeedingPassword(accounts, ["moduo", "g-1", "i-1"], new Set())).toEqual([]);
  });

  it("asks nothing while the server's answer isn't in (null)", () => {
    expect(caldavNeedingPassword(accounts, ["c-1"], null)).toEqual([]);
  });
});

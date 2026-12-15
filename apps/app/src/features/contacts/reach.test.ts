// HW-22 proof: People to reach merges Needs attention and Reconnect into one
// list, one row per person with the first reason that applies, in words.

import { describe, expect, it } from "@rstest/core";

import type { Contact } from "./model";
import {
  bringBack,
  followUpWhy,
  peopleToReach,
  type PeopleToReachInput,
  putOffLater,
  reachSpan,
  readLater,
} from "./reach";

const NOW = new Date("2026-12-14T10:40:00Z");
const TODAY = "2026-12-14";

function daysAgo(n: number): string {
  return new Date(NOW.getTime() - n * 86_400_000).toISOString();
}

function contact(over: Partial<Contact>): Contact {
  return {
    id: "c0",
    workspaceId: "w",
    ownerId: "u",
    name: "Someone",
    email: null,
    emails: [],
    phone: null,
    phones: [],
    addresses: [],
    urls: [],
    dates: [],
    title: null,
    companyId: null,
    status: "active",
    custom: {},
    isFavorite: false,
    notesInline: "",
    avatarUrl: null,
    createdAt: daysAgo(400),
    updatedAt: daysAgo(0),
    deletedAt: null,
    ...over,
  };
}

function reach(over: Partial<PeopleToReachInput>) {
  return peopleToReach({
    contacts: [],
    companies: [],
    followUps: [],
    today: TODAY,
    now: NOW,
    ...over,
  });
}

describe("merged list", () => {
  it("puts follow-ups, quiet leads and quiet people in one list, one row each", () => {
    const rows = reach({
      contacts: [
        contact({
          id: "paulina",
          name: "Paulina Zielińska",
          email: "paulina@zs.pl",
          companyId: "zs",
          updatedAt: daysAgo(40),
        }),
        contact({ id: "ewa", name: "Ewa Wójcik", status: "lead", updatedAt: daysAgo(21 + 14) }),
        contact({ id: "jonas", name: "Jonas Schmidt", companyId: "nw", updatedAt: daysAgo(42) }),
        contact({ id: "tomasz", name: "Tomasz Lewandowski", status: "", updatedAt: daysAgo(61) }),
        contact({ id: "fresh", name: "Fresh", updatedAt: daysAgo(3) }),
      ],
      companies: [
        { id: "zs", name: "Zielińska Studio" },
        { id: "nw", name: "Northwind" },
      ],
      followUps: [{ contactId: "paulina", dueOn: TODAY, title: "The workshop contract" }],
    });
    expect(rows.map((r) => [r.name, r.why, r.company])).toEqual([
      ["Paulina Zielińska", "Follow-up due today", "Zielińska Studio"],
      ["Ewa Wójcik", "Lead quiet for 5 weeks", null],
      ["Tomasz Lewandowski", "Last talked 2 months ago", null],
      ["Jonas Schmidt", "Last talked 6 weeks ago", "Northwind"],
    ]);
    // A follow-up wins over being quiet, and carries what it's about and the address.
    expect(rows[0]).toMatchObject({
      reason: "follow-up",
      about: "The workshop contract",
      email: "paulina@zs.pl",
    });
    expect(rows[3]).toMatchObject({ reason: "quiet", about: null, email: null });
  });

  it("someone on both old lists shows once", () => {
    // An active contact quiet for 40 days was on Needs attention (> 14) and Reconnect (> 30).
    const rows = reach({ contacts: [contact({ id: "a", name: "Ana", updatedAt: daysAgo(40) })] });
    expect(rows).toHaveLength(1);
  });

  it("keeps each old list's threshold", () => {
    const rows = reach({
      contacts: [
        contact({ id: "a14", name: "Active 14", status: "active", updatedAt: daysAgo(14) }),
        contact({ id: "a15", name: "Active 15", status: "active", updatedAt: daysAgo(15) }),
        contact({ id: "l30", name: "Lead 30", status: "lead", updatedAt: daysAgo(30) }),
        contact({ id: "l31", name: "Lead 31", status: "lead", updatedAt: daysAgo(31) }),
        contact({ id: "d30", name: "Dormant 30", status: "dormant", updatedAt: daysAgo(30) }),
        contact({ id: "d31", name: "Dormant 31", status: "dormant", updatedAt: daysAgo(31) }),
        contact({ id: "x", name: "Archived", status: "archived", updatedAt: daysAgo(300) }),
      ],
    });
    expect(rows.map((r) => r.contactId).sort()).toEqual(["a15", "d31", "l31"]);
  });

  it("counts a follow-up from the day it's due, the latest one first", () => {
    const rows = reach({
      contacts: [
        contact({ id: "a", name: "A" }),
        contact({ id: "b", name: "B" }),
        contact({ id: "c", name: "C" }),
      ],
      followUps: [
        { contactId: "a", dueOn: "2026-12-13", title: "Yesterday's" },
        { contactId: "b", dueOn: "2026-12-04", title: "Older" },
        { contactId: "b", dueOn: "2026-12-11", title: "Newer" },
        { contactId: "c", dueOn: "2026-12-18", title: "Not yet due" },
      ],
    });
    expect(rows.map((r) => [r.contactId, r.why, r.about])).toEqual([
      ["b", "Follow-up due 10 days ago", "Older"],
      ["a", "Follow-up due yesterday", "Yesterday's"],
    ]);
  });

  it("leaves out someone put off with Later until the day it ends", () => {
    const ana = contact({ id: "a", name: "Ana", updatedAt: daysAgo(40) });
    expect(reach({ contacts: [ana], later: { a: "2026-12-21" } })).toEqual([]);
    expect(reach({ contacts: [ana], later: { a: TODAY } })).toHaveLength(1);
  });
});

describe("words", () => {
  it("says a span in days, weeks, months or years", () => {
    expect(reachSpan(1)).toBe("1 day");
    expect(reachSpan(13)).toBe("13 days");
    expect(reachSpan(14)).toBe("2 weeks");
    expect(reachSpan(59)).toBe("8 weeks");
    expect(reachSpan(60)).toBe("2 months");
    expect(reachSpan(400)).toBe("1 year");
    expect(followUpWhy(0)).toBe("Follow-up due today");
    expect(followUpWhy(3)).toBe("Follow-up due 3 days ago");
  });

  it("has no middle dot and no full stop", () => {
    const rows = reach({
      contacts: [contact({ id: "a", name: "A", status: "lead", updatedAt: daysAgo(90) })],
    });
    for (const r of rows) expect(r.why).not.toMatch(/[·.]$|·/);
  });
});

describe("Later", () => {
  it("puts someone off for a week and drops the weeks that ended", () => {
    const later = putOffLater({ old: "2026-12-10", kept: "2026-12-20" }, "a", TODAY);
    expect(later).toEqual({ kept: "2026-12-20", a: "2026-12-21" });
    expect(bringBack(later, "a")).toEqual({ kept: "2026-12-20" });
  });

  it("reads only well-formed days from a config", () => {
    expect(readLater({ later: { a: "2026-12-21", b: 3, c: "soon" } })).toEqual({
      a: "2026-12-21",
    });
    expect(readLater({ later: ["a"] })).toEqual({});
    expect(readLater({})).toEqual({});
  });
});

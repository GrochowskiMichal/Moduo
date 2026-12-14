// CF-9 (chat-final call 15): typed `from:`, `in:` and `has:file`, and days you pick.

import { describe, expect, it } from "@rstest/core";

import {
  dateBounds,
  dateRangeLabel,
  isDateRange,
  pickedDays,
  pickedRange,
  searchDimensions,
  searchQuery,
} from "./model";
import { readTypedFilters } from "./typed-filters";

const ctx = {
  people: [
    { userId: "u-sofia", name: "Sofia Ortiz" },
    { userId: "u-sofie", name: "Sofie Lund" },
    { userId: "u-lukasz", name: "Łukasz Żółw" },
  ],
  conversations: [
    { id: "c-launch", label: "Kestrel launch" },
    { id: "c-kestrel", label: "Kestrel" },
    { id: "c-acme", label: "acme" },
  ],
  selfId: "u-me",
};

describe("typed filters", () => {
  it("from:, in: and has:file come out of the words", () => {
    const read = readTypedFilters("deck from:lukasz in:acme has:file budget", ctx);
    expect(read).toMatchObject({
      words: "deck budget",
      filters: { from: "u-lukasz", in: "c-acme", file: "1" },
      typed: true,
      problem: null,
    });
    // Resolved tokens leave the box when they move to the bar.
    expect(read.rest).toBe("deck budget");
  });

  it("names: quoted, without diacritics or case, @ and # tolerated, from:me", () => {
    expect(readTypedFilters('from:"Sofia Ortiz"', ctx).filters).toEqual({ from: "u-sofia" });
    expect(readTypedFilters("FROM:@ŁUKASZ", ctx).filters).toEqual({ from: "u-lukasz" });
    expect(readTypedFilters("in:#acme", ctx).filters).toEqual({ in: "c-acme" });
    expect(readTypedFilters("from:me", ctx).filters).toEqual({ from: "u-me" });
    // A whole name wins over the longer names it starts.
    expect(readTypedFilters("in:kestrel", ctx).filters).toEqual({ in: "c-kestrel" });
    expect(readTypedFilters('in:"kestrel launch"', ctx).filters).toEqual({ in: "c-launch" });
  });

  it("a name that matches nobody or several says so, and the search waits", () => {
    expect(readTypedFilters("deck from:zed", ctx)).toMatchObject({
      words: "deck",
      problem: "No one matches from:zed",
      typed: true,
    });
    expect(readTypedFilters("from:sof", ctx).problem).toBe("More than one person matches from:sof");
    expect(readTypedFilters("in:nowhere", ctx).problem).toBe("No conversation matches in:nowhere");
    expect(readTypedFilters("has:link", ctx).problem).toBe("has:link isn't a filter; try has:file");
    // An unresolved token stays in the box when the others move to the bar.
    expect(readTypedFilters("from:zed in:acme deck", ctx).rest).toBe("from:zed deck");
  });

  it("two people with the same whole name are more than one, never the first", () => {
    const twins = {
      ...ctx,
      people: [
        { userId: "a1", name: "Alex" },
        { userId: "a2", name: "Alex" },
      ],
    };
    expect(readTypedFilters("deck from:alex", twins)).toMatchObject({
      filters: {},
      problem: "More than one person matches from:alex",
    });
  });

  it("the box keeps a quoted word that looks like a token; only the resolved token leaves", () => {
    expect(readTypedFilters('from:"x in:acme" in:acme', ctx).rest).toBe('from:"x in:acme"');
  });

  it("only at a word's start, and a bare key while typing is just a word", () => {
    expect(readTypedFilters("info:x", ctx)).toMatchObject({ words: "info:x", typed: false });
    expect(readTypedFilters("deck from:", ctx)).toMatchObject({
      words: "deck from:",
      typed: false,
    });
    expect(readTypedFilters("from outside", ctx).typed).toBe(false);
  });
});

describe("days you pick", () => {
  const now = new Date(2026, 11, 8, 15, 0);

  it("travel in the link as two local days, in order, and read on the chip", () => {
    const range = pickedRange(new Date(2026, 10, 30), new Date(2026, 10, 1));
    expect(range).toBe("2026-11-01..2026-11-30");
    expect(isDateRange(range)).toBe(true);
    expect(dateRangeLabel(range, now)).toBe("Nov 1 to Nov 30");
    expect(dateRangeLabel(pickedRange(new Date(2026, 10, 3)), now)).toBe("Nov 3");
    expect(dateRangeLabel("7d", now)).toBe("Past 7 days");
  });

  it("refuse what isn't a real, ordered pair of days", () => {
    for (const bad of [
      "2026-11-31..2026-12-01",
      "2026-12-01..2026-11-01",
      "2026-11-01",
      "x..y",
      7,
    ]) {
      expect(isDateRange(bad)).toBe(false);
      expect(pickedDays(bad)).toBeNull();
    }
  });

  it("keep both days whole: from the first midnight to the midnight after the last", () => {
    const b = dateBounds("2026-11-01..2026-11-30", now);
    expect(b.after).toBe(new Date(2026, 10, 1).toISOString());
    expect(b.until).toBe(new Date(2026, 11, 1).toISOString());
    expect(dateBounds("7d", now).until).toBeNull();
    const q = searchQuery("w", { q: "deck", date: "2026-11-01..2026-11-30" }, now);
    expect(q).toMatchObject({ after: b.after, until: b.until, query: "deck" });
  });

  it("the Date filter offers the days you picked beside the presets", () => {
    const date = searchDimensions({
      people: [],
      conversations: [],
      date: "2026-11-01..2026-11-30",
    }).find((d) => d.id === "date");
    expect(date?.options.map((o) => o.label)).toEqual([
      "Today",
      "Past 7 days",
      "Past 30 days",
      "Past year",
      "Nov 1 to Nov 30",
    ]);
  });
});

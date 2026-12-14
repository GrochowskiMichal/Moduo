// MV4-8: Mail v4's search grammar (specs/mail-v4.md §10, 22 a; AC54): plain dates on
// the clock and the house order, the file and place filters as chips, suggestions as
// you type and picking one, and the empty state's alternatives.

import { describe, expect, it } from "@rstest/core";

import { V4_NOW_MS } from "../testing/v4-fixture";
import { parseMailQuery } from "./query";
import {
  applySuggestion,
  flatSuggestions,
  parseV4Query,
  partialOf,
  rangeText,
  settledText,
  v4Alternatives,
  type V4QueryContext,
  v4Suggestions,
} from "./v4-query";

/** The fixture's Tuesday 25 Nov 2025, a Monday-first week, "17 Nov". */
const ctx: V4QueryContext = {
  nowMs: V4_NOW_MS,
  weekStartsOn: 1,
  dateOrder: "day_month",
  caps: { fileKinds: true, larger: true, setAside: true },
};
const at = (y: number, m: number, d: number) => new Date(y, m, d).getTime();

describe("parseV4Query", () => {
  it("turns plain dates into their days on the clock, each with its range", () => {
    const week = parseV4Query("last week", ctx);
    expect(week.query.afterMs).toBe(at(2025, 10, 17));
    expect(week.query.beforeMs).toBe(at(2025, 10, 24));
    expect(week.parts).toEqual([
      { text: "last week", kind: "date", chip: "last week (17–23 Nov)" },
    ]);
    const month = parseV4Query("last month", ctx);
    expect(month.query.afterMs).toBe(at(2025, 9, 1));
    expect(month.query.beforeMs).toBe(at(2025, 10, 1));
    expect(month.parts[0]?.chip).toBe("last month (1–31 Oct)");
  });

  it("follows the week's first day and the date order", () => {
    const sunday = parseV4Query("last week", { ...ctx, weekStartsOn: 0, dateOrder: "month_day" });
    expect(sunday.query.afterMs).toBe(at(2025, 10, 16));
    expect(sunday.parts[0]?.chip).toBe("last week (Nov 16–22)");
    expect(parseV4Query("yesterday", ctx).parts[0]?.chip).toBe("yesterday (24 Nov)");
    expect(parseV4Query("last year", ctx).parts[0]?.chip).toBe("last year (2024)");
    expect(rangeText({ afterMs: at(2025, 9, 27), beforeMs: at(2025, 10, 3) }, "day_month")).toBe(
      "27 Oct – 2 Nov",
    );
  });

  it("draws the frame's query: from: as text, has:pdf and the date as chips", () => {
    const p = parseV4Query("from:ana has:pdf last month", ctx);
    expect(p.parts.map((x) => x.chip ?? x.text)).toEqual([
      "from:ana",
      "has:pdf",
      "last month (1–31 Oct)",
    ]);
    expect(p.query.from).toEqual(["ana"]);
    expect(p.query.fileKinds).toEqual(["pdf"]);
    expect(p.query.hasAttachment).toBe(true);
    expect(p.query.words).toEqual([]);
    expect(p.filesOnly).toBe(false);
  });

  it("reads larger:, has:image and the in: places, and keeps ⌘K's operators", () => {
    const p = parseV4Query("larger:5mb has:image in:snoozed in:set-aside", ctx);
    expect(p.query.largerThanBytes).toBe(5 * 1024 * 1024);
    expect(p.query.fileKinds).toEqual(["image"]);
    expect(p.query.place).toBe("set_aside");
    const sent = parseV4Query("in:sent invoice", ctx);
    expect(sent.query.inRole).toBe("sent");
    expect(sent.query.words).toEqual(["invoice"]);
    expect(sent.parts[0]).toEqual({ text: "in:sent", kind: "place", chip: "in:sent" });
  });

  it("calls has:attachment the Files chip, and only file filters list files", () => {
    const files = parseV4Query("has:attachment", ctx);
    expect(files.parts[0]?.chip).toBe("Files");
    expect(files.query.hasAttachment).toBe(true);
    expect(files.filesOnly).toBe(true);
    expect(parseV4Query("has:pdf larger:1mb", ctx).filesOnly).toBe(true);
    expect(parseV4Query("has:attachment ana", ctx).filesOnly).toBe(false);
  });

  it("leaves filters the engine can't run as plain words", () => {
    const none = { ...ctx, caps: { fileKinds: false, larger: false, setAside: false } };
    const p = parseV4Query("has:pdf larger:5mb in:set-aside", none);
    expect(p.query.words).toEqual(["has:pdf", "larger:5mb", "in:set-aside"]);
    expect(p.query.fileKinds).toBeUndefined();
    expect(p.parts.every((x) => x.chip === null)).toBe(true);
  });

  it("leaves ⌘K's parser as it was", () => {
    expect(parseMailQuery("last week has:pdf").words).toEqual(["last", "week", "has:pdf"]);
  });
});

describe("v4Suggestions", () => {
  it("offers the dates with their ranges, the filters and recent searches, as drawn", () => {
    const { groups, active } = v4Suggestions("from:ana last", ctx, ["from:sam rebrand"]);
    expect(groups.map((g) => g.id)).toEqual(["dates", "filters", "recent"]);
    expect(groups[0]!.rows.map((r) => [r[0]!.label, r[0]!.hint])).toEqual([
      ["last week", "17–23 Nov"],
      ["last month", "1–31 Oct"],
    ]);
    expect(groups[1]!.rows.map((r) => r.map((o) => o.label).join(", "))).toEqual([
      "has:pdf, has:image, has:attachment",
      "larger:5mb",
      "in:set-aside, in:snoozed, in:sent",
    ]);
    expect(groups[2]!.rows[0]![0]).toMatchObject({ label: "from:sam rebrand", icon: "history" });
    // "last" starts "last week": it's highlighted, so ↵ takes it.
    expect(active).toBe(0);
  });

  it("offers Files on an empty query and highlights nothing", () => {
    const { groups, active } = v4Suggestions("", ctx, []);
    expect(groups[0]!.rows[0]![0]).toMatchObject({ label: "Files", text: "has:attachment" });
    expect(active).toBeNull();
  });

  it("narrows the filters to an operator being typed and drops ones already in", () => {
    const { groups, active } = v4Suggestions("has:pdf ha", ctx, []);
    const filters = groups.find((g) => g.id === "filters")!;
    expect(filters.rows.flat().map((o) => o.text)).toEqual(["has:image", "has:attachment"]);
    expect(active).toBeNull();
    const colon = v4Suggestions("has:pdf has:", ctx, []);
    expect(flatSuggestions(colon.groups)[colon.active ?? -1]?.text).toBe("has:image");
  });

  it("picks: finishes the word being typed, joins the end, or replaces with a recent", () => {
    const [week] = flatSuggestions(v4Suggestions("from:ana last", ctx, []).groups);
    expect(applySuggestion("from:ana last", week!)).toBe("from:ana last week ");
    expect(applySuggestion("from:ana last w", week!)).toBe("from:ana last week ");
    expect(applySuggestion("crops", { id: "p", label: "has:pdf", text: "has:pdf" })).toBe(
      "crops has:pdf ",
    );
    expect(
      applySuggestion("crops", { id: "r", label: "x", text: "from:sam rebrand", whole: true }),
    ).toBe("from:sam rebrand ");
    expect(partialOf("from:ana last w")).toEqual({ partial: "last w", start: 9 });
  });
});

describe("v4Suggestions: what ↵ takes", () => {
  it("highlights a date from four letters and a filter once its colon is typed", () => {
    const flat = (t: string) => {
      const { groups, active } = v4Suggestions(t, ctx, []);
      return active === null ? null : flatSuggestions(groups)[active]!.text;
    };
    expect(flat("invoice yes")).toBeNull();
    expect(flat("invoice to")).toBeNull();
    expect(flat("invoice has")).toBeNull();
    expect(flat("invoice yest")).toBe("yesterday");
    expect(flat("invoice has:")).toBe("has:pdf");
  });

  it("reads a quoted date word as a word", () => {
    expect(parseV4Query('"today"', ctx).query.words).toEqual(["today"]);
  });
});

describe("settledText", () => {
  it("leaves a half-typed date or filter out of the search until it's finished", () => {
    expect(settledText("from:ana last")).toBe("from:ana ");
    expect(settledText("from:ana has:p")).toBe("from:ana ");
    expect(settledText("from:ana last month")).toBe("from:ana last month");
    expect(settledText("harbour crops")).toBe("harbour crops");
  });
});

describe("v4Alternatives", () => {
  it("offers the other spelling, then a date and a file filter, as drawn", () => {
    expect(v4Alternatives("harbor crops", ctx)).toEqual([
      "harbour crops",
      "crops last month",
      "crops has:image",
    ]);
  });

  it("takes a date or a file filter away when the search has one", () => {
    expect(v4Alternatives("invoice last month has:pdf", ctx)).toEqual([
      "invoice has:pdf",
      "invoice last month",
    ]);
  });
});

// HW-36 — Recent notes' shaper: Notes' recent rows as Home's rows (W33, `rnotesW`).
import { describe, expect, it } from "@rstest/core";

import { formatPastDay, formatTime } from "@/lib/time-format";

import { noteFirstLine, noteTouched, type RecentNoteRow, shapeRecentNotes } from "./home";

// Monday 14 December 2026, 10:40 local time.
const NOW = new Date(2026, 11, 14, 10, 40);
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 0).toISOString();

function row(p: Partial<RecentNoteRow> & { id: string }): RecentNoteRow {
  return {
    id: p.id,
    title: p.title ?? p.id,
    bodyText: p.bodyText ?? "",
    updatedAt: p.updatedAt ?? at(14),
    isArchived: p.isArchived ?? false,
    publishedAt: p.publishedAt ?? null,
  };
}

describe("Recent notes' rows", () => {
  it("lists the last touched first", () => {
    const out = shapeRecentNotes(
      [
        row({ id: "old", updatedAt: at(2) }),
        row({ id: "new", updatedAt: at(14) }),
        row({ id: "mid", updatedAt: at(11) }),
      ],
      NOW,
    );
    expect(out.map((n) => n.id)).toEqual(["new", "mid", "old"]);
  });

  it("leaves archived notes out, as Notes' tree does", () => {
    const out = shapeRecentNotes(
      [row({ id: "kept" }), row({ id: "archived", isArchived: true })],
      NOW,
    );
    expect(out.map((n) => n.id)).toEqual(["kept"]);
  });

  it("shows the title, a globe when published, and the first line under the title", () => {
    const [note] = shapeRecentNotes(
      [
        row({
          id: "n",
          title: "Workshop agenda v2",
          bodyText:
            "Workshop agenda v2\nDay one: research readout. Day two: three directions, then a vote.\n\nLogistics",
          publishedAt: at(10),
        }),
      ],
      NOW,
    );
    expect(note).toMatchObject({
      title: "Workshop agenda v2",
      firstLine: "Day one: research readout. Day two: three directions, then a vote.",
      published: true,
    });
  });

  it("names a note with no title as Notes does", () => {
    const [note] = shapeRecentNotes([row({ id: "n", title: "  ", bodyText: "" })], NOW);
    expect(note.title).toBe("Untitled");
    expect(note.firstLine).toBe("");
    expect(note.published).toBe(false);
  });

  it("says when it was touched: the time today, else the day", () => {
    expect(noteTouched(at(14, 9), NOW)).toBe(formatTime(at(14, 9)));
    expect(noteTouched(at(13), NOW)).toBe("Yesterday");
    expect(noteTouched(at(11), NOW)).toBe(formatPastDay(at(11), NOW));
    expect(noteTouched(at(2), NOW)).toBe(formatPastDay(at(2), NOW));
    // This week is a weekday (no digits); further back is the date, never relative ("2h ago").
    expect(noteTouched(at(11), NOW)).not.toMatch(/\d/);
    expect(noteTouched(at(2), NOW)).toMatch(/\b2\b/);
    expect(noteTouched(at(2), NOW)).not.toMatch(/ago/);
    expect(noteTouched("not a date", NOW)).toBe("");
  });
});

describe("a note's first line", () => {
  it("is the first line that isn't the title, its spaces collapsed", () => {
    expect(noteFirstLine("Roadmap", "Roadmap\n\n  Ship   NO-9 first \nthen NO-10")).toBe(
      "Ship NO-9 first",
    );
  });

  it("is the text's first line when it doesn't repeat the title", () => {
    expect(noteFirstLine("Phase 2 risks", "Timeline slips.\nJonas owns the copy.")).toBe(
      "Timeline slips.",
    );
  });

  it("knows the title echoed back even when its spaces differ", () => {
    expect(noteFirstLine("Phase  2 risks", "Phase 2 risks\nJonas owns the copy.")).toBe(
      "Jonas owns the copy.",
    );
  });

  it("is empty for a note with only its title", () => {
    expect(noteFirstLine("Just a title", "Just a title\n")).toBe("");
  });

  it("is capped for a very long line", () => {
    expect(noteFirstLine("T", `T\n${"word ".repeat(100)}`).length).toBeLessThanOrEqual(200);
  });
});

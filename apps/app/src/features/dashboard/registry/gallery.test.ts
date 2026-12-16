// HW-5 (AC8, H18, H29, H84 a) — the gallery lists widgets by module first,
// then "Across modules", then "Extras" (widgets with no module), and search
// finds them across categories.

import { describe, expect, it } from "@rstest/core";

import { WIDGET_TYPES, type WidgetType } from "../engine/types";
import { WIDGET_CATALOG } from "./catalog";
import { GALLERY_CATEGORIES, galleryCategory, galleryGroups, searchGallery } from "./gallery";

describe("gallery categories (H18, H29)", () => {
  it("module categories come first, then Across modules, then Extras", () => {
    expect(GALLERY_CATEGORIES).toEqual([
      "Tasks",
      "Calendar",
      "Mail",
      "Chat",
      "Notes",
      "Contacts",
      "Across modules",
      "Extras",
    ]);
  });

  it("every kind has one of them", () => {
    for (const type of WIDGET_TYPES) {
      expect(GALLERY_CATEGORIES).toContain(galleryCategory(type));
    }
  });

  it("a widget with no module is an Extra; Email is Mail", () => {
    for (const type of ["clock", "weather", "countdown", "habits", "pomodoro"] as const) {
      expect(galleryCategory(type)).toBe("Extras");
    }
    expect(galleryCategory("email")).toBe("Mail");
    expect(galleryCategory("today")).toBe("Calendar");
    expect(galleryCategory("upcoming")).toBe("Tasks");
    expect(galleryCategory("focus-timer")).toBe("Tasks");
  });

  it("groups what's offered in category order and leaves out empty categories", () => {
    const offered: WidgetType[] = ["weather", "upcoming", "today", "clock", "focus"];
    const groups = galleryGroups(offered);
    expect(groups.map((g) => g.category)).toEqual(["Tasks", "Calendar", "Extras"]);
    expect(groups[0]?.types).toEqual(["focus", "upcoming"]);
    expect(groups[2]?.types).toEqual(["clock", "weather"]);
  });
});

describe("gallery search", () => {
  it("finds by name across categories, case and spacing aside", () => {
    const offered = WIDGET_TYPES.filter((t) => !WIDGET_CATALOG[t].replacedBy);
    const hits = searchGallery(offered, "  NOTE ");
    expect(hits).toContain("recent-notes");
    for (const type of hits) {
      expect(WIDGET_CATALOG[type].label.toLowerCase()).toContain("note");
    }
    expect(searchGallery(offered, "zzz")).toEqual([]);
    expect(searchGallery(["clock", "focus"], "")).toEqual(["focus", "clock"]);
  });
});

// HW-5 — how the gallery groups and finds widgets (H18, H29, H84 a). Pure, no
// React, so the test imports it alone.
//
// By module first, then "Across modules" (a widget that reads more than one
// module), then "Extras" (a widget with no module: Clock, Weather, Countdown).
// A kind's category comes from its catalog module, with the studio's own
// placings below for the kinds whose module label says otherwise.

import type { WidgetType } from "../engine/types";
import { WIDGET_CATALOG } from "./catalog";

export const GALLERY_CATEGORIES = [
  "Tasks",
  "Calendar",
  "Mail",
  "Chat",
  "Notes",
  "Contacts",
  "Across modules",
  "Extras",
] as const;

export type GalleryCategory = (typeof GALLERY_CATEGORIES)[number];

/** Where the studio puts a kind when its catalog module doesn't say (studio groups 1 to 5). */
const PLACED: Partial<Record<WidgetType, GalleryCategory>> = {
  activity: "Chat",
  board: "Chat",
  pinned: "Notes",
  soundspace: "Across modules",
};

/** The catalog's module names that aren't the category's own. */
// Focus is Tasks' own view, so its timer (HW-11) sits with Tasks.
const MODULE_ALIAS: Record<string, GalleryCategory> = {
  Email: "Mail",
  Mail: "Mail",
  Focus: "Tasks",
};

export function galleryCategory(type: WidgetType): GalleryCategory {
  const placed = PLACED[type];
  if (placed) return placed;
  const module = WIDGET_CATALOG[type].moduleLabel;
  if (!module) return "Extras";
  const alias = MODULE_ALIAS[module];
  if (alias) return alias;
  const own = GALLERY_CATEGORIES.find((c) => c === module);
  return own ?? "Across modules";
}

export interface GalleryGroup {
  category: GalleryCategory;
  types: WidgetType[];
}

const byLabel = (a: WidgetType, b: WidgetType) =>
  WIDGET_CATALOG[a].label.localeCompare(WIDGET_CATALOG[b].label);

/** What's offered, by category in the gallery's order, each by name. Empty categories are left out. */
export function galleryGroups(offered: readonly WidgetType[]): GalleryGroup[] {
  return GALLERY_CATEGORIES.map((category) => ({
    category,
    types: offered.filter((t) => galleryCategory(t) === category).sort(byLabel),
  })).filter((g) => g.types.length > 0);
}

/** The offered widgets whose name holds the words typed, in the gallery's order. */
export function searchGallery(offered: readonly WidgetType[], query: string): WidgetType[] {
  const q = query.trim().toLowerCase();
  const ordered = galleryGroups(offered).flatMap((g) => g.types);
  if (!q) return ordered;
  return ordered.filter((t) => WIDGET_CATALOG[t].label.toLowerCase().includes(q));
}

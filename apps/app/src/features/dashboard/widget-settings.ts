// HW-3, HW-7 — the settings every widget has, kept in its `config` (saved
// through `updateConfig`, never `commitWidgets`): its name and its title row.
// The widget's own options live next to these under their own keys.

/** The config key for the "Title row" setting: true hides the tile's title row. */
export const TITLE_HIDDEN_KEY = "titleHidden";

/** Whether the widget's title row is switched off (H17 b). Anything but `true` shows it. */
export function isTitleHidden(config: Record<string, unknown>): boolean {
  return config[TITLE_HIDDEN_KEY] === true;
}

/** The config patch for the "Title row" setting. */
export function titleRowPatch(hidden: boolean): Record<string, unknown> {
  return { [TITLE_HIDDEN_KEY]: hidden };
}

/** The config key for the widget's own name (H17 b, H89 a). */
export const NAME_KEY = "name";

/** The longest name the Name field takes, as a page's name (HW-6). */
export const NAME_MAX = 60;

/**
 * The name the person gave the widget, or null: it then reads as its kind
 * ("Agenda"). A blank or non-text value is no name.
 */
export function widgetName(config: Record<string, unknown>): string | null {
  const name = config[NAME_KEY];
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, NAME_MAX) : null;
}

/** The Name field's config patch. The patch only merges, so a blank name is how it clears. */
export function namePatch(name: string): Record<string, unknown> {
  return { [NAME_KEY]: name.trim().slice(0, NAME_MAX) };
}

// HW-3 — the settings every widget has, kept in its `config` (saved through
// `updateConfig`, never `commitWidgets`). The widget's own options live next
// to these under their own keys; HW-7 adds the name here.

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

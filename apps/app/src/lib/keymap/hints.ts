// "Show keyboard hints" (SN-2, AC6, Assumption 5): one switch, synced per person
// (`preferences.keyHints`). Off, the keys beside menu items and in tooltips are hidden by
// one attribute on <html> (global.css hides `[data-key-hint]`, the menus' shortcut slots
// and the top bar's key); the ? sheet, Settings → Keyboard and teaching copy still show
// keys. The bar's hint line (SN-3) and Mail read `keyHints` themselves.

export const KEY_HINTS_ATTRIBUTE = "data-key-hints";

export function applyKeyHints(on: boolean): void {
  if (typeof document === "undefined") return;
  if (on) document.documentElement.removeAttribute(KEY_HINTS_ATTRIBUTE);
  else document.documentElement.setAttribute(KEY_HINTS_ATTRIBUTE, "off");
}

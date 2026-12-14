// A binding with the keys that work now: the preset's and the person's own over the table's
// (lib/keymap/layers.ts, SN-2). What the keys sheets, menus and hints show. Kept out of
// ./index.ts so it only loads with the pages that show keys.

import { activeKeyMap } from "./preset";
import { type HotkeyDef, type HotkeyId, HOTKEYS } from "./registry";

export function liveDef(id: HotkeyId): HotkeyDef {
  const keys = activeKeyMap()?.[id];
  return keys ? { ...HOTKEYS[id], keys } : HOTKEYS[id];
}

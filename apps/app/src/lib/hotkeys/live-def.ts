// A binding with the keyboard preset's keys, when one is on (./preset.ts, MV4-12b): what
// the keys sheets, menus and hints show. Kept out of ./index.ts so it only loads with the
// pages that show keys.

import { activeKeyMap } from "./preset";
import { type HotkeyDef, type HotkeyId, HOTKEYS } from "./registry";

export function liveDef(id: HotkeyId): HotkeyDef {
  const keys = activeKeyMap()?.[id];
  return keys ? { ...HOTKEYS[id], keys } : HOTKEYS[id];
}

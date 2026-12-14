// A pressed key as the table writes keys (SN-2, Settings → Keyboard's "Press keys…"):
// "Mod+Shift+T", "Shift+/" for ?, "Alt+N" for ⌥N whatever letter the layout types there.
// Letters, digits and punctuation are read by their physical key (`event.code`), as the
// bindings match them, so a Polish layout's ⌥N records ⌥N, not ń; other keys by name.

import {
  type HotkeyChord as Hotkey,
  normalizeHotkey,
  normalizeKeyName,
  PUNCTUATION_CODE_MAP,
  validateHotkey,
} from "@tanstack/hotkeys";

const MODIFIER_NAMES = new Set(["Meta", "Control", "Alt", "Shift", "AltGraph", "OS", "Hyper"]);

function physicalKey(event: KeyboardEvent): string | null {
  const code = event.code ?? "";
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (digit) return digit[1];
  const punctuation = (PUNCTUATION_CODE_MAP as Record<string, string>)[code];
  if (punctuation) return punctuation;
  if (code === "Space" || event.key === " ") return "Space";
  const named = normalizeKeyName(event.key);
  // A key the library knows: no issue at all (an unknown key is only a warning).
  const check = validateHotkey(named);
  return check.valid && check.warnings.length === 0 ? named : null;
}

/**
 * The key a keydown pressed, or null for a lone modifier, a composing input method or a
 * key the table can't write. `Mod` is ⌘ on a Mac and Ctrl elsewhere.
 */
export function hotkeyFromEvent(event: KeyboardEvent, isMac: boolean): Hotkey | null {
  if (event.isComposing || MODIFIER_NAMES.has(event.key)) return null;
  const key = physicalKey(event);
  if (!key) return null;
  const mods: string[] = [];
  const mod = isMac ? event.metaKey : event.ctrlKey;
  if (mod) mods.push("Mod");
  if (isMac && event.ctrlKey) mods.push("Control");
  if (!isMac && event.metaKey) mods.push("Meta");
  if (event.altKey) mods.push("Alt");
  if (event.shiftKey) mods.push("Shift");
  return normalizeHotkey([...mods, key].join("+") as Hotkey, isMac ? "mac" : "windows");
}

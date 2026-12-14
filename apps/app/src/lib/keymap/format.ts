// How a key from the table reads on screen (SN-1): "⌘⇧K" on a Mac, "Ctrl Shift K"
// elsewhere, `?` for Shift+/, a chord's steps with a space ("G I"). The tooltips, menus,
// the top bar and the ? sheet all write keys through here, so a key reads the same
// everywhere it is named.

import { type HotkeyBinding, isSequenceKey } from "../hotkeys/registry";

const MAC_MODS: Record<string, string> = {
  Control: "⌃",
  Meta: "⌘",
  Mod: "⌘",
  Alt: "⌥",
  Shift: "⇧",
};
const OTHER_MODS: Record<string, string> = {
  Control: "Ctrl",
  Meta: "Win",
  Mod: "Ctrl",
  Alt: "Alt",
  Shift: "Shift",
};
// ⌃ before ⌘ as macOS menus write it; ⌘ before ⌥ and ⇧ as Moduo's keys always have (⌘⇧K).
const MOD_ORDER = ["Control", "Meta", "Mod", "Alt", "Shift"];

const KEY_NAMES: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "↵",
  Escape: "Esc",
  Backspace: "⌫",
  Delete: "Del",
  // ⌘= is the unshifted ⌘+ (zoom in); a minus reads as the minus sign.
  "=": "+",
  "-": "−",
};

/** Shifted keys that read as the character they type (US layout, as Mail's legend writes them). */
const SHIFTED: Record<string, string> = { "Shift+/": "?", "Shift+3": "#", "Shift+2": "@" };

function formatStroke(stroke: string, isMac: boolean): string {
  if (SHIFTED[stroke]) return SHIFTED[stroke];
  const plusKey = stroke.endsWith("++");
  const parts = (plusKey ? stroke.slice(0, -2) : stroke).split("+").filter(Boolean);
  const key = plusKey ? "+" : (parts.pop() ?? "");
  const mods = MOD_ORDER.filter((m) => parts.includes(m));
  const name = KEY_NAMES[key] ?? key;
  const names = isMac ? MAC_MODS : OTHER_MODS;
  return isMac
    ? `${mods.map((m) => names[m]).join("")}${name}`
    : [...mods.map((m) => names[m]), name].join(" ");
}

/** One binding as it reads on this platform. */
export function formatKey(binding: HotkeyBinding, isMac: boolean): string {
  return isSequenceKey(binding)
    ? binding.map((s) => formatStroke(s, isMac)).join(" ")
    : formatStroke(binding, isMac);
}

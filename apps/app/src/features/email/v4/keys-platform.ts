// How a key reads on this computer (specs/mail-v4.md §15, §16, AC67): on a Mac the
// glyphs as written (⌘⇧D, ⌥1, ⇧S); on Windows (and any computer that isn't a Mac) the
// words the frame draws, joined by + (Ctrl+Shift+D, Alt+1, Shift+S). Mail v4 keeps its
// keys in Mac glyphs and turns them into words only where it shows them, through this
// one helper, so a key's data (`aria-keyshortcuts`, which action it is) never changes.

import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";

const WORDS: Record<string, string> = { "⌘": "Ctrl", "⌥": "Alt", "⇧": "Shift" };

/** A modifier joins the key after it with + ("⇧E" → "Shift+E"); alone it stays a word. */
const ALONE = /^[\s\-–,)]?$/;

/** "⌘⇧D" as this computer reads it: "⌘⇧D" on a Mac, "Ctrl+Shift+D" elsewhere. */
export function keyText(label: string, mac = isMacPlatform()): string {
  if (mac) return label;
  return label.replace(/[⌘⌥⇧]/g, (glyph, at: number) => {
    const next = label.charAt(at + 1);
    return WORDS[glyph] + (ALONE.test(next) ? "" : "+");
  });
}

/** The Windows look (window buttons drawn by the page, an ordinary draft window). */
export const windowsLook = (): boolean => !isMacPlatform();

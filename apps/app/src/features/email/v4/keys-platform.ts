// How a key reads on this computer (specs/mail-v4.md §15, §16, AC67): on a Mac the
// glyphs as written (⌘⇧D, ⌥1, ⇧S); on Windows (and any computer that isn't a Mac) the
// words, spaced as the rest of the app writes them (Ctrl Shift D, Alt 1, Shift S; call
// 127 b, `lib/shortcuts.ts`). Mail v4 keeps its keys in Mac glyphs and turns them into
// words only where it shows them, through this one helper, so a key's data
// (`aria-keyshortcuts`, which action it is) never changes.
//
// Keyboard presets (MV4-12b): Mail's screens name Moduo's keys ("h" beside Snooze); with
// another preset on, `keyText` shows that preset's key for the same binding instead.

import {
  itemActionBinding,
  type ItemActionDef,
  type ItemActionSurface,
} from "@/lib/actions/item-actions";
import { liveDef } from "@/lib/hotkeys/live-def";
import { activeKeyMap } from "@/lib/hotkeys/preset";
import { type HotkeyId, HOTKEYS, keysFor } from "@/lib/hotkeys/registry";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";

import { formatMailKey } from "../keys";

const WORDS: Record<string, string> = { "⌘": "Ctrl", "⌥": "Alt", "⇧": "Shift" };

/** A modifier is spaced from the key after it ("⇧E" → "Shift E"); alone it stays a word. */
const ALONE = /^[\s\-–,)]?$/;
/** "Ctrl+⇧R" from the older key tables reads with spaces too. */
const PLUS = /\b(Ctrl|Alt|Shift|Win)\+(?=\S)/g;

/** A key as written (Mac glyphs) in this computer's words, with no preset applied. */
export function keyWords(label: string, mac = isMacPlatform()): string {
  if (mac) return label;
  return label
    .replace(/[⌘⌥⇧]/g, (glyph, at: number) => {
      const next = label.charAt(at + 1);
      return WORDS[glyph] + (ALONE.test(next) ? "" : " ");
    })
    .replace(PLUS, "$1 ");
}

/** Moduo's mail keys as Mail's screens write them ("s", "⇧S", "#"), to their binding. */
let byLabel: Map<string, HotkeyId> | null = null;
function bindingOf(label: string): HotkeyId | undefined {
  if (!byLabel) {
    byLabel = new Map();
    for (const id of Object.keys(HOTKEYS) as HotkeyId[]) {
      const def = HOTKEYS[id];
      if (def.scope !== "email") continue;
      for (const k of keysFor(def, true)) {
        const text = formatMailKey(k, true);
        if (!byLabel.has(text)) byLabel.set(text, id);
      }
    }
  }
  return byLabel.get(label);
}

/** "p" under Superhuman / Gmail reads "s" (Pin): the preset's first key for that binding. A
 *  bare letter is matched either case (the bar's mode rows write "S") and keeps it. */
function presetLabel(label: string, mac: boolean): string {
  const map = activeKeyMap();
  if (!map) return label;
  const letter = /^[A-Z]$/.test(label);
  const id = bindingOf(letter ? label.toLowerCase() : label);
  if (!id || !map[id]) return label;
  const key = keysFor(liveDef(id), mac)[0];
  if (!key) return label;
  const text = formatMailKey(key, mac);
  return letter && /^[a-z]$/.test(text) ? text.toUpperCase() : text;
}

/** "⌘⇧D" as this computer reads it: "⌘⇧D" on a Mac, "Ctrl Shift D" elsewhere; under a
 *  preset, a key the preset moved reads as the preset's. */
export function keyText(label: string, mac = isMacPlatform()): string {
  return keyWords(presetLabel(label, mac), mac);
}

/**
 * An action's key from the one action list (SN-11) as Mail's screens write it: Moduo's key
 * through `keyText`, so a preset's key shows as it always has. ⌫ reads "Del" off a Mac, as
 * Mail's rows have always written Delete.
 */
export function actionKeyText(
  action: ItemActionDef,
  mac = isMacPlatform(),
  on?: ItemActionSurface,
): string | null {
  const binding = itemActionBinding(action, true, { on, live: false });
  if (!binding) return null;
  // ⌫ as Mail's rows have always written it, whichever of Delete's keys comes first.
  if (binding === "Backspace") return mac ? "⌫" : "Del";
  return keyText(formatMailKey(binding, true), mac);
}

const ARIA: Record<string, string> = {
  "⌥": "Alt",
  "⇧": "Shift",
  "⌃": "Control",
  "↵": "Enter",
  Ctrl: "Control",
  Win: "Meta",
  Esc: "Escape",
  Del: "Delete",
};

/** The same key for `aria-keyshortcuts`, through the same preset lookup as `keyText`:
 *  "⇧S" reads "Shift+S", "⌘↵" "Meta+Enter" on a Mac ("Control+Enter" elsewhere), a
 *  preset's "Ctrl+⇧R" "Control+Shift+R", and under Superhuman the Pin button's "p"
 *  reads "s". */
export function keyAria(label: string, mac = isMacPlatform()): string {
  return presetLabel(label, mac)
    .split(" ")
    .map((part) =>
      (part.match(/Ctrl|Alt|Win|Esc|Del|[⌘⌥⇧⌃↵]|[^⌘⌥⇧⌃↵+]+/g) ?? [])
        .map((t) => (t === "⌘" ? (mac ? "Meta" : "Control") : (ARIA[t] ?? t)))
        .join("+"),
    )
    .join(" ");
}

/** The Windows look (window buttons drawn by the page, an ordinary draft window). */
export const windowsLook = (): boolean => !isMacPlatform();

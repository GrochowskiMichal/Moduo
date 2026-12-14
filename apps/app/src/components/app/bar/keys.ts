// The bar's own keys while it is open (specs/search-and-new.md §0, §1; SN-3): the verbs
// switch or close, a number picks a module, holding the number key's modifier shows the
// numbers. Pure, so the web build's ⌥ keys are testable.
//
// The keys come from the one key table: the verbs are `palette` (⌘K) and `new-item` (⌘N,
// ⌥N), and the numbers are the "Go to" keys (Mod+{n}). Inside the bar they are read on the
// bar's own keydown, before the app's global bindings (which skip a key the bar claimed), so
// a number picks a module instead of leaving the bar (Assumption 7's claim, element-local).
// Digits match the physical key (`event.code`), so ⌘3 works on AZERTY (Assumption 8).

import { keysFor } from "../../../lib/hotkeys";
import { liveDef } from "../../../lib/hotkeys/live-def";
import { type HotkeyBinding, isSequenceKey } from "../../../lib/hotkeys/registry";
import { formatKey } from "../../../lib/keymap/format";
import { command } from "../../../lib/keymap/table";
import type { BarVerb } from "./scope";

/** What a keydown in the bar means. */
export type BarKeyAction = { type: "verb"; verb: BarVerb } | { type: "number"; n: number } | null;

export type BarKeyEvent = Pick<
  KeyboardEvent,
  "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
>;

export type BarKeyContext = {
  isMac: boolean;
  /** The browser build: New is ⌥N and the numbers are ⌥1–7 (call 14 a). */
  web: boolean;
};

/** How many numbers the bar reads (Home and six modules). */
const MAX_N = 7;

type Stroke = { mod: boolean; alt: boolean; shift: boolean; key: string };

function parseStroke(stroke: string): Stroke {
  const parts = stroke.split("+");
  const key = parts.pop() ?? "";
  return {
    mod: parts.includes("Mod"),
    alt: parts.includes("Alt"),
    shift: parts.includes("Shift"),
    key: key.toLowerCase(),
  };
}

/** The physical key's letter or digit ("KeyK" → "k", "Digit3" → "3"). */
function physical(code: string): string | null {
  const m = /^(?:Key|Digit)(\w)$/.exec(code);
  return m?.[1]?.toLowerCase() ?? null;
}

function matches(stroke: Stroke, e: BarKeyEvent, ctx: BarKeyContext): boolean {
  const mod = ctx.isMac ? e.metaKey : e.ctrlKey;
  const other = ctx.isMac ? e.ctrlKey : e.metaKey;
  if (mod !== stroke.mod || other || e.altKey !== stroke.alt || e.shiftKey !== stroke.shift) {
    return false;
  }
  return (physical(e.code) ?? e.key.toLowerCase()) === stroke.key;
}

/** A command's single-stroke keys from the table (chords and positional keys aside). */
function strokesOf(id: "palette" | "new-item", isMac: boolean): Stroke[] {
  const out: Stroke[] = [];
  for (const k of keysFor(liveDef(id), isMac)) if (!isSequenceKey(k)) out.push(parseStroke(k));
  return out;
}

/**
 * ⌥N types a letter where the keyboard layout makes one (ń on Polish), so inside the line
 * it never switches verbs mid-word; ⌥N that makes no letter (a dead key) is New.
 */
function typesALetter(e: BarKeyEvent, stroke: Stroke): boolean {
  return (
    stroke.alt && e.key.length === 1 && /\p{L}/u.test(e.key) && e.key.toLowerCase() !== stroke.key
  );
}

function verbOf(e: BarKeyEvent, ctx: BarKeyContext): BarVerb | null {
  if (strokesOf("palette", ctx.isMac).some((s) => matches(s, e, ctx))) return "find";
  const isNew = (s: Stroke) => matches(s, e, ctx) && !typesALetter(e, s);
  return strokesOf("new-item", ctx.isMac).some(isNew) ? "new" : null;
}

function numberOf(e: BarKeyEvent, ctx: BarKeyContext): number | null {
  const digit = /^Digit([1-9])$/.exec(e.code);
  const n = digit ? Number(digit[1]) : 0;
  if (n < 1 || n > MAX_N || e.shiftKey) return null;
  const mod = ctx.isMac ? e.metaKey : e.ctrlKey;
  const other = ctx.isMac ? e.ctrlKey : e.metaKey;
  if (other) return null;
  if (mod && !e.altKey) return n;
  return ctx.web && e.altKey && !mod ? n : null;
}

export function barKeyAction(e: BarKeyEvent, ctx: BarKeyContext): BarKeyAction {
  const verb = verbOf(e, ctx);
  if (verb) return { type: "verb", verb };
  const n = numberOf(e, ctx);
  return n === null ? null : { type: "number", n };
}

/** The key whose hold shows the numbers: ⌘ on a Mac, Ctrl elsewhere, ⌥ in the browser. */
export function holdKey(ctx: BarKeyContext): "Meta" | "Control" | "Alt" {
  if (ctx.web) return "Alt";
  return ctx.isMac ? "Meta" : "Control";
}

/** How a number reads in the bar: ⌘3, or ⌥3 in the browser (Ctrl 3 elsewhere). */
export function numberLabel(n: number, ctx: BarKeyContext): string {
  return formatKey(`${ctx.web ? "Alt" : "Mod"}+${n}` as HotkeyBinding, ctx.isMac);
}

/** The hold key's glyph for the hint line ("Hold ⌘ for numbers"). */
export function holdLabel(ctx: BarKeyContext): string {
  const key = holdKey(ctx);
  if (ctx.isMac) return key === "Alt" ? "⌥" : "⌘";
  return key === "Alt" ? "Alt" : "Ctrl";
}

/** How a verb's key reads: ⌘K, and New as ⌥N in the browser (the table's `web` key). */
export function verbLabel(verb: BarVerb, ctx: BarKeyContext): string {
  const id = verb === "find" ? "palette" : "new-item";
  const web = ctx.web ? command(id).web?.[0] : undefined;
  const key = web ?? keysFor(liveDef(id), ctx.isMac)[0];
  return key ? formatKey(key, ctx.isMac) : "";
}

// New → Event in the bar, the parts with no screen (specs/search-and-new.md AC27, SN-9;
// frame #new-event): the day strip (the named day, your events on it, the new one placed,
// the first clash), the words a pill gives back, and the repeat choices. The words are read
// by Calendar's composer (composer/parse.ts), so the bar and the grid agree.

import { clashFor } from "./composer/hops";
import {
  type ComposerBusy,
  type ComposerContext,
  type ComposerParse,
  type ComposerTokenKind,
  parseComposer,
} from "./composer/parse";

const HOUR = 3_600_000;

export type StripBlock = { title: string; left: number; width: number };

export type DayStrip = {
  /** The day shown (local midnight). */
  dayStartMs: number;
  /** The hour marks drawn, every two hours inside the window. */
  marks: { hour: number; left: number }[];
  events: StripBlock[];
  /** The new event, where it would go. */
  placed: StripBlock;
  /** Your first event it overlaps, or null. */
  clash: ComposerBusy | null;
};

/**
 * The strip for a new event from `startMs` to `endMs`: its day's working hours, widened to
 * hold every event of yours that day and the new one; positions in percent of the width.
 */
export function dayStrip(q: {
  startMs: number;
  endMs: number;
  title: string;
  workStartMinute: number;
  workEndMinute: number;
  busyOn: (dayStartMs: number) => ComposerBusy[];
}): DayStrip {
  const start = new Date(q.startMs);
  const dayStartMs = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const busy = q.busyOn(dayStartMs);
  const hourOf = (ms: number) => (ms - dayStartMs) / HOUR;
  let from = Math.floor(q.workStartMinute / 60);
  let to = Math.ceil(q.workEndMinute / 60);
  for (const b of [...busy, { startMs: q.startMs, endMs: q.endMs }]) {
    from = Math.min(from, Math.floor(Math.max(0, hourOf(b.startMs))));
    to = Math.max(to, Math.ceil(Math.min(24, hourOf(b.endMs))));
  }
  const span = Math.max(1, to - from);
  const pct = (ms: number) => Math.min(100, Math.max(0, ((hourOf(ms) - from) / span) * 100));
  const block = (title: string, s: number, e: number): StripBlock => ({
    title,
    left: pct(s),
    width: Math.max(0, pct(e) - pct(s)),
  });
  const marks: DayStrip["marks"] = [];
  for (let h = from + 1; h < to; h++) {
    if (h % 2 === 0) marks.push({ hour: h, left: pct(dayStartMs + h * HOUR) });
  }
  return {
    dayStartMs,
    marks,
    events: busy.map((b) => block(b.title, b.startMs, b.endMs)),
    placed: block(q.title, q.startMs, q.endMs),
    clash: clashFor(q.startMs, q.endMs, () => busy),
  };
}

/** A stand-in for words kept as words: the reader sees no date, place or person in it. */
const KEEP = "";

/**
 * Read the line as Calendar's composer does, with the `kept` words left as words (a pill
 * clicked back into the line, AC21): they are hidden from the reader, then put back in the
 * title where they stood.
 */
export function readEventLine(
  text: string,
  kept: readonly string[],
  ctx: ComposerContext,
): ComposerParse {
  let masked = text;
  const hidden: string[] = [];
  for (const words of kept) {
    const at = masked.indexOf(words);
    if (!words || at === -1) continue;
    masked = masked.slice(0, at) + KEEP.repeat(words.length) + masked.slice(at + words.length);
    hidden.push(words);
  }
  const parsed = parseComposer(masked, ctx);
  if (hidden.length === 0) return parsed;
  let title = parsed.title;
  for (const words of hidden) title = title.replace(KEEP.repeat(words.length), words);
  return { ...parsed, title: title.replaceAll(KEEP, "") };
}

/** One pill: what it reads as, and the words that made it (given back when clicked). */
export type EventPill = { key: string; kind: ComposerTokenKind | "when"; words: string[] };

/** The line's pills: day and time together as When, then each person, place and calendar. */
export function eventPills(text: string, parsed: ComposerParse): EventPill[] {
  const when: string[] = [];
  const rest: EventPill[] = [];
  for (const t of parsed.tokens) {
    const words = text.slice(t.start, t.end);
    if (!words.trim()) continue;
    if (t.kind === "day" || t.kind === "time") when.push(words);
    else if (t.kind !== "kind")
      rest.push({ key: `${t.kind}:${t.start}`, kind: t.kind, words: [words] });
  }
  const whenPill: EventPill[] = when.length ? [{ key: "when", kind: "when", words: when }] : [];
  return [...whenPill, ...rest];
}

/** Repeat choices (Calendar C10): an RRULE without the "RRULE:" prefix, as events keep it. */
export const REPEATS = [
  { label: "Every day", rrule: "FREQ=DAILY" },
  { label: "Every weekday", rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" },
  { label: "Every week", rrule: "FREQ=WEEKLY" },
  { label: "Every month", rrule: "FREQ=MONTHLY" },
] as const;

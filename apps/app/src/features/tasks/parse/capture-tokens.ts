// The capture title's grammar (tasks-v3 §10, calls 33, 33a, 92; TV-U14). Pure:
// no React, no Lexical, no runtime, so the rules are unit-tested here and the
// editor only turns what's typed into segments.
//
// A capture title is text with tokens in it. A token is something the `@`, `#`
// or `/` menu recognised:
// - tokens that SET a property (a person, a team, a tag, a date, a `/`
//   command) leave the title when the task is created and fill their pill (92);
// - tokens that LINK a thing (a contact, note, email, event or task) stay in
//   the title as words and become links ("Call @Anna about @Acme rebrand"
//   still reads as a sentence);
// - a project never stays a token: picking one moves it into the destination
//   row at once (the editor does that).
// Plain date words ("tomorrow 3pm", "every Tuesday") are read by the capture
// parser and leave the title too, unless the person kept them as words (Esc on
// the highlight). An explicit date (a `/` command or a date set on the pill)
// wins over date words, which then stay the person's words.

import type { EntityRef } from "../../../lib/entity-links";
import { findSigilWords, isoDay } from "../../spine/grammar";
import type { PriorityLevel, RecurrenceRule } from "../model";
import { dropQuotes, parseCapture, type ParsedCapture } from "./capture-parser";

/** A recognised token in a capture title. */
export type CaptureToken =
  | { kind: "person"; userId: string; label: string }
  | { kind: "team"; teamId: string; label: string; letters?: string | null; color?: string | null }
  /** A tag by id, or a new one to make by name (`tagId: null`). */
  | { kind: "tag"; tagId: string | null; label: string; color?: string | null }
  /** A due day (`YYYY-MM-DD`): `/today`, `/tomorrow`, `/next week`, `/date`, `/due …`. */
  | { kind: "due"; day: string; label: string }
  /** A scheduled time (ISO): `/schedule …`. */
  | { kind: "schedule"; at: string; label: string }
  | { kind: "repeat"; rule: RecurrenceRule; label: string }
  | { kind: "priority"; level: PriorityLevel; label: string }
  | { kind: "estimate"; minutes: number; label: string }
  /** A reminder time (ISO): `/remind 4pm`. */
  | { kind: "remind"; at: string; label: string }
  /** A linked thing: it stays in the title as words and becomes a link. */
  | { kind: "thing"; ref: EntityRef; label: string };

export type CaptureTokenKind = CaptureToken["kind"];

/**
 * One piece of a capture title: words, or a token. Words marked `literal`
 * are never read as a date: they were pasted, or a recognised part was undone
 * there (call 38 a). Only that run stays words; the same words typed again
 * elsewhere are read.
 */
export type TitleSegment = { text: string; literal?: true } | { token: CaptureToken };

/** Fields that hold one value: a second token of the kind replaces the first. */
export const SINGLE_VALUE_KINDS: ReadonlySet<CaptureTokenKind> = new Set([
  "person",
  "team",
  "due",
  "schedule",
  "repeat",
  "priority",
  "estimate",
  "remind",
]);

/** The token kinds that set a date (one wins over date words). */
const DATE_KINDS: ReadonlySet<CaptureTokenKind> = new Set(["due", "schedule", "repeat"]);

/** Does this token leave the title on save (92)? Everything but a linked thing. */
export function leavesTitle(token: CaptureToken): boolean {
  return token.kind !== "thing";
}

/** What a token reads as when it falls back to words (a replaced one, Esc). */
export function tokenText(token: CaptureToken): string {
  switch (token.kind) {
    case "person":
    case "team":
      return `@${token.label}`;
    case "tag":
      return `#${token.label}`;
    case "thing":
      return token.label;
    default:
      return token.label;
  }
}

/** Dates set by hand on the pills (they beat date words, like a `/` command). */
export type ManualDates = {
  dueDay?: string | null;
  scheduledAt?: string | null;
  recurrence?: RecurrenceRule | null;
};

export type ResolveOptions = {
  now?: Date;
  /** Date phrases the person kept as words (Esc on the highlight). */
  keep?: readonly string[];
  /** Dates set on the pills: when any is set, date words stay words. */
  manualDates?: ManualDates;
};

/** A capture title, read. */
export type ResolvedTitle = {
  /** The title the task gets: words and linked things, without property tokens or dates. */
  title: string;
  /**
   * The words as the date reader saw them: text segments, things' names, one
   * space per property token. `highlights` point into this.
   */
  text: string;
  /** Where each text segment starts in `text` (by segment index; tokens are absent). */
  segmentStarts: Map<number, number>;
  /** Date words that apply, as `[start, end)` in `text` (what capture highlights). */
  highlights: Array<[number, number]>;
  /** The phrases behind `highlights`, in order. */
  phrases: string[];
  /** The last token of each single-value kind. */
  single: Partial<{ [K in CaptureTokenKind]: Extract<CaptureToken, { kind: K }> }>;
  /** Every tag token, first to last, without repeats. */
  tags: Array<Extract<CaptureToken, { kind: "tag" }>>;
  /** Every linked thing, without repeats. */
  things: Array<Extract<CaptureToken, { kind: "thing" }>>;
  /** What the date words say, when they apply (no explicit date anywhere). */
  words: ParsedCapture | null;
};

const collapse = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();

/**
 * Read a capture title. Property tokens drop out of the title; linked things
 * stay as their names; date words are read (and leave the title) only when no
 * explicit date is set by a token or a pill.
 */
export function resolveTitle(
  segments: readonly TitleSegment[],
  opts: ResolveOptions = {},
): ResolvedTitle {
  const now = opts.now ?? new Date();
  let text = "";
  const segmentStarts = new Map<number, number>();
  const ignore: Array<[number, number]> = [];
  const single: ResolvedTitle["single"] = {};
  const tags: ResolvedTitle["tags"] = [];
  const things: ResolvedTitle["things"] = [];
  const seenTags = new Set<string>();
  const seenThings = new Set<string>();

  segments.forEach((segment, index) => {
    if ("text" in segment) {
      segmentStarts.set(index, text.length);
      if (segment.literal) ignore.push([text.length, text.length + segment.text.length]);
      text += segment.text;
      return;
    }
    const token = segment.token;
    if (token.kind === "thing") {
      // Its name stays, but is never read as a date ("Prepare @Monday notes").
      const start = text.length;
      text += token.label;
      ignore.push([start, text.length]);
      const key = `${token.ref.type}:${token.ref.id}`;
      if (!seenThings.has(key)) {
        seenThings.add(key);
        things.push(token);
      }
      return;
    }
    // A property token leaves a gap, so the words on either side stay apart.
    text += " ";
    if (token.kind === "tag") {
      const key = token.tagId ?? `new:${token.label.toLowerCase()}`;
      if (!seenTags.has(key)) {
        seenTags.add(key);
        tags.push(token);
      }
      return;
    }
    (single as any)[token.kind] = token;
  });

  const manual = opts.manualDates ?? {};
  const explicitDate =
    [...DATE_KINDS].some((k) => k in single) ||
    Boolean(manual.dueDay || manual.scheduledAt || manual.recurrence);

  // Offsets below are into the trimmed text; keep the lead to map back.
  const lead = text.length - text.trimStart().length;
  const shifted = ignore.map(([a, b]): [number, number] => [a - lead, b - lead]);
  let words: ParsedCapture | null = null;
  let title: string;
  if (explicitDate) {
    title = collapse(dropQuotes(text.trim(), shifted));
  } else {
    const parsed = parseCapture(text, now, { keep: opts.keep, ignore: shifted });
    if (parsed.matched || parsed.unparsedRecurrence) words = parsed;
    title = collapse(parsed.title);
  }
  const highlights = (words?.spans ?? []).map(([a, b]): [number, number] => [a + lead, b + lead]);
  return {
    title,
    text,
    segmentStarts,
    highlights,
    phrases: highlights.map(([a, b]) => text.slice(a, b)),
    single,
    tags,
    things,
    words: words?.matched ? words : null,
  };
}

/** The dates a capture ends up with: a token, else the pills, else the words. */
export type CaptureDates = {
  /** `YYYY-MM-DD` (a date alone sets due, 33a). */
  dueDay: string | null;
  /** A deadline's time, "HH:MM", from words like "do piątku o 15" (SN-7). */
  dueTime: string | null;
  /** ISO; a date with a time schedules it. */
  scheduledAt: string | null;
  recurrence: RecurrenceRule | null;
};

/** A local day (`YYYY-MM-DD`) from an ISO time. */
export function localDay(iso: string): string {
  return isoDay(new Date(iso));
}

export function captureDates(resolved: ResolvedTitle, manual: ManualDates = {}): CaptureDates {
  const { single } = resolved;
  // Per field, a token beats a hand pick; either beats date words.
  if (
    single.due ||
    single.schedule ||
    single.repeat ||
    manual.dueDay ||
    manual.scheduledAt ||
    manual.recurrence
  ) {
    const recurrence = single.repeat?.rule ?? manual.recurrence ?? null;
    return {
      dueDay: single.due?.day ?? manual.dueDay ?? null,
      dueTime: null,
      scheduledAt: single.schedule?.at ?? manual.scheduledAt ?? recurrence?.nextOccurrence ?? null,
      recurrence,
    };
  }
  const words = resolved.words;
  if (!words) return { dueDay: null, dueTime: null, scheduledAt: null, recurrence: null };
  return {
    dueDay: words.dueDate ? localDay(words.dueDate) : null,
    dueTime: words.dueDate ? words.dueTime : null,
    scheduledAt: words.scheduledAt,
    recurrence: words.recurrence,
  };
}

// ── undoing a recognised part (call 38 a, AC21) ─────────────────────────────

/** Adjacent text runs of the same kind joined (a literal run stays its own). */
function joinText(segments: readonly TitleSegment[]): TitleSegment[] {
  const out: TitleSegment[] = [];
  for (const s of segments) {
    if ("text" in s && s.text === "") continue;
    const last = out[out.length - 1];
    if (last && "text" in last && "text" in s && !last.literal && !s.literal) {
      out[out.length - 1] = { text: last.text + s.text };
    } else {
      out.push(s);
    }
  }
  return out;
}

/**
 * Undo recognised words: `[start, end)` of the text segment at `index` (a
 * highlighted date) turns into literal words there. Clicking its pill or ⌫
 * right after it does this; the same words typed again elsewhere still read.
 */
export function undoWords(
  segments: readonly TitleSegment[],
  index: number,
  start: number,
  end: number,
): TitleSegment[] {
  const segment = segments[index];
  if (!segment || !("text" in segment) || segment.literal || end <= start) return [...segments];
  const before = segment.text.slice(0, start);
  const words = segment.text.slice(start, end);
  const after = segment.text.slice(end);
  return joinText([
    ...segments.slice(0, index),
    { text: before },
    { text: words, literal: true },
    { text: after },
    ...segments.slice(index + 1),
  ]);
}

/**
 * Undo several recognised runs at once (one date pill can stand on "pt" and
 * "o 15"): each `[start, end)` of its text segment turns literal, as
 * `undoWords` does for one. Spans are in the segments as given.
 */
export function undoWordSpans(
  segments: readonly TitleSegment[],
  spans: ReadonlyArray<{ index: number; start: number; end: number }>,
): TitleSegment[] {
  const out: TitleSegment[] = [];
  segments.forEach((segment, index) => {
    const mine = spans
      .filter((sp) => sp.index === index && sp.end > sp.start)
      .sort((a, b) => a.start - b.start);
    if (!("text" in segment) || segment.literal || mine.length === 0) {
      out.push(segment);
      return;
    }
    let at = 0;
    for (const sp of mine) {
      const start = Math.max(sp.start, at);
      if (sp.end <= start) continue;
      out.push({ text: segment.text.slice(at, start) });
      out.push({ text: segment.text.slice(start, sp.end), literal: true });
      at = sp.end;
    }
    out.push({ text: segment.text.slice(at) });
  });
  return joinText(out);
}

/**
 * Undo a token: its words go back into the line as literal text ("@Anna Lee",
 * "#billing", "Tomorrow"), so a date token's label isn't read again as a date.
 */
export function undoToken(segments: readonly TitleSegment[], index: number): TitleSegment[] {
  const segment = segments[index];
  if (!segment || !("token" in segment)) return [...segments];
  return joinText([
    ...segments.slice(0, index),
    { text: tokenText(segment.token), literal: true },
    ...segments.slice(index + 1),
  ]);
}

// ── a date cleared by hand (MOD-133) ────────────────────────────────────────

/** The pills a hand clear empties that the title could fill again. */
export type ClearedDateField = "due" | "schedule" | "repeat" | "remind";

/** Where each date pill's value sits, in the pills' and the dates' shape alike. */
const DATE_KEY = { due: "dueDay", schedule: "scheduledAt", repeat: "recurrence" } as const;

/**
 * The phrases to keep as words when a date pill is cleared by hand (its × or
 * its picker's clear), so the clear sticks (MOD-133). Otherwise the next read
 * sets it again: the field's token falls back to its words ("Tomorrow",
 * "Remind Oct 16, 4:00 PM"), which the date reader reads, and date words the
 * value came from are still in the title. Kept, they stay the person's words,
 * as Esc on a highlight keeps them. Of the date words, only the phrase behind
 * this field when one is ("every week" for a cleared repeat, so "tomorrow
 * 3pm" still schedules), else all of them.
 */
export function keepOnClear(
  segments: readonly TitleSegment[],
  field: ClearedDateField,
  opts: ResolveOptions = {},
): string[] {
  const added: string[] = [];
  // The title once the field's tokens have fallen back to their words.
  const after = segments.map((s): TitleSegment => {
    if (!("token" in s) || s.token.kind !== field) return s;
    const text = tokenText(s.token);
    if (text.trim()) added.push(text);
    return { text };
  });
  // A reminder is never read from words: its token's words are enough.
  if (field === "remind") return added;
  const key = DATE_KEY[field];
  const manual: ManualDates = { ...opts.manualDates, [key]: null };
  const read = (extra: readonly string[]) => {
    const keep = [...(opts.keep ?? []), ...added, ...extra];
    const resolved = resolveTitle(after, { ...opts, keep, manualDates: manual });
    return { resolved, value: captureDates(resolved, manual)[key] };
  };
  // A round per phrase the words could still set it from; three is plenty.
  for (let round = 0; round < 3; round++) {
    const { resolved, value } = read([]);
    // Unset, or set by something other than words (a repeat's next session).
    if (!value || !resolved.words) break;
    const fresh = resolved.phrases.filter((p) => !added.includes(p));
    if (fresh.length === 0) break;
    const behind = fresh.find((p) => !read([p]).value);
    if (behind) {
      added.push(behind);
      break;
    }
    added.push(...fresh);
  }
  return added;
}

// ── typed lines (subtasks, pasted lists) ────────────────────────────────────

/** Who and what a typed line's `@` and `#` words can name. */
export type PlainLineContext = {
  people: ReadonlyArray<{ userId: string; name: string }>;
  teams: ReadonlyArray<{
    id: string;
    name: string;
    letters?: string | null;
    color?: string | null;
  }>;
  tags: ReadonlyArray<{ id: string; name: string; color?: string | null }>;
};

/** "anna" names "Anna Kowalski" (a first name or the whole name, no spaces). */
function nameMatches(name: string, word: string): boolean {
  const w = word.toLowerCase();
  const full = name.toLowerCase();
  return full.replace(/\s+/g, "") === w || full.split(/\s+/)[0] === w;
}

/**
 * A line typed without menus (a subtask, a pasted line) as segments: `@word`
 * naming exactly one person or team and `#word` naming an existing tag become
 * tokens; anything else (`C#`, `#123`, `and/or`, an `@` nobody answers to)
 * stays text. `/today`-family commands stay in the words, where the date
 * reader takes them (with a clock time, they schedule).
 */
export function segmentsFromLine(line: string, ctx: PlainLineContext): TitleSegment[] {
  const text = line;
  const segments: TitleSegment[] = [];
  let at = 0;
  for (const word of findSigilWords(text, { sigils: ["@", "#"], final: true })) {
    let token: CaptureToken | null = null;
    if (word.sigil === "@") {
      const people = ctx.people.filter((p) => nameMatches(p.name, word.word));
      const teams = ctx.teams.filter((t) => nameMatches(t.name, word.word));
      if (people.length === 1 && teams.length === 0) {
        token = { kind: "person", userId: people[0].userId, label: people[0].name };
      } else if (teams.length === 1 && people.length === 0) {
        const t = teams[0];
        token = {
          kind: "team",
          teamId: t.id,
          label: t.name,
          letters: t.letters ?? null,
          color: t.color ?? null,
        };
      }
    } else {
      const tag = ctx.tags.find((t) => t.name.toLowerCase() === word.word.toLowerCase());
      if (tag) token = { kind: "tag", tagId: tag.id, label: tag.name, color: tag.color ?? null };
    }
    if (!token) continue;
    if (word.start > at) segments.push({ text: text.slice(at, word.start) });
    segments.push({ token });
    at = word.end;
  }
  if (at < text.length) segments.push({ text: text.slice(at) });
  return segments;
}

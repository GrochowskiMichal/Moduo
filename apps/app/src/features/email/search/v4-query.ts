// Mail v4's search grammar (specs/mail-v4.md §10, 22 a): ⌘K's operators (query.ts)
// plus plain dates ("last week"), `has:pdf` / `has:image`, `larger:5mb` and
// `in:set-aside` / `in:snoozed`. It lifts its own tokens out of the text and hands
// the rest to `parseMailQuery`, so operators have one parser. Kept apart from
// query.ts, which ⌘K loads on every screen: this file loads with Mail only.
// Pure: the clock, the week's first day and the date order come in.

import type { DateOrder } from "@contracts/vocabularies";

import type { MailSearchQuery } from "@/lib/runtime.types.mail-engine";

import { isMailQueryEmpty, type MailQueryContext, parseMailQuery } from "./query";

/** What the engine can filter on (the real one ignores fields it doesn't know). */
export type V4SearchCaps = { fileKinds: boolean; larger: boolean; setAside: boolean };

export type V4QueryContext = MailQueryContext & {
  nowMs: number;
  /** 0 = Sunday … 6 = Saturday (Settings → Time & region). */
  weekStartsOn: number;
  dateOrder: DateOrder;
  caps: V4SearchCaps;
};

export type V4PartKind = "word" | "date" | "file" | "place";

/** One piece of the query as typed; `chip` is its chip's words, null for plain text. */
export type V4QueryPart = { text: string; kind: V4PartKind; chip: string | null };

export type V4ParsedQuery = {
  query: MailSearchQuery;
  parts: V4QueryPart[];
  /** Only file filters (`has:attachment`, `has:pdf`, `larger:5mb`): the list shows files. */
  filesOnly: boolean;
  hasDate: boolean;
  hasFileFilter: boolean;
  empty: boolean;
};

export const DATE_PHRASES = [
  "today",
  "yesterday",
  "this week",
  "last week",
  "this month",
  "last month",
  "this year",
  "last year",
] as const;
type DatePhrase = (typeof DATE_PHRASES)[number];

export type DayRange = { afterMs: number; beforeMs: number };

const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime();

/** A plain date's days on the clock: `afterMs` its first day's start, `beforeMs` the
 *  start of the day after its last. */
export function plainDateRange(phrase: DatePhrase, nowMs: number, weekStartsOn: number): DayRange {
  const n = new Date(nowMs);
  const [y, m, d] = [n.getFullYear(), n.getMonth(), n.getDate()];
  const back = (n.getDay() - weekStartsOn + 7) % 7;
  switch (phrase) {
    case "today":
      return { afterMs: day(y, m, d), beforeMs: day(y, m, d + 1) };
    case "yesterday":
      return { afterMs: day(y, m, d - 1), beforeMs: day(y, m, d) };
    case "this week":
      return { afterMs: day(y, m, d - back), beforeMs: day(y, m, d - back + 7) };
    case "last week":
      return { afterMs: day(y, m, d - back - 7), beforeMs: day(y, m, d - back) };
    case "this month":
      return { afterMs: day(y, m, 1), beforeMs: day(y, m + 1, 1) };
    case "last month":
      return { afterMs: day(y, m - 1, 1), beforeMs: day(y, m, 1) };
    case "this year":
      return { afterMs: day(y, 0, 1), beforeMs: day(y + 1, 0, 1) };
    case "last year":
      return { afterMs: day(y - 1, 0, 1), beforeMs: day(y, 0, 1) };
  }
}

const monthName = (d: Date) => new Intl.DateTimeFormat(undefined, { month: "short" }).format(d);

/** A range in the house order: "17–23 Nov" (or "Nov 17–23"), "27 Oct – 2 Nov", "2025". */
export function rangeText(r: DayRange, order: DateOrder): string {
  const a = new Date(r.afterMs);
  const b = new Date(r.beforeMs - 1);
  const dm = (d: Date) =>
    order === "day_month" ? `${d.getDate()} ${monthName(d)}` : `${monthName(d)} ${d.getDate()}`;
  const wholeYear =
    a.getMonth() === 0 && a.getDate() === 1 && b.getMonth() === 11 && b.getDate() === 31;
  if (wholeYear && a.getFullYear() === b.getFullYear()) return String(a.getFullYear());
  if (a.toDateString() === b.toDateString()) return dm(a);
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear())
    return order === "day_month"
      ? `${a.getDate()}–${b.getDate()} ${monthName(b)}`
      : `${monthName(b)} ${a.getDate()}–${b.getDate()}`;
  return `${dm(a)} – ${dm(b)}`;
}

type Token = { raw: string; value: string };

/** Whitespace-separated, a `"…"` run kept as one token (as query.ts reads it). */
function tokens(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(/(\S*?)"([^"]*)"?|(\S+)/g)) {
    const value = m[3] ?? `${m[1]}${m[2]}`;
    if (value) out.push({ raw: m[0], value });
  }
  return out;
}

const UNIT: Record<string, number> = { k: 1024, m: 1024 * 1024, g: 1024 * 1024 * 1024 };

/** `larger:5mb` in bytes; null when it isn't a size. */
export function largerBytes(token: string): number | null {
  const m = /^larger:(\d+(?:\.\d+)?)([kmg])b?$/i.exec(token);
  if (!m) return null;
  return Math.round(Number(m[1]) * UNIT[m[2]!.toLowerCase()]!);
}

const FILE_KINDS: Record<string, "pdf" | "image"> = { pdf: "pdf", image: "image", images: "image" };
const PLACES: Record<string, "snoozed" | "set_aside"> = {
  snoozed: "snoozed",
  "set-aside": "set_aside",
  setaside: "set_aside",
};

type Lifted = {
  part: V4QueryPart;
  apply?: (q: MailSearchQuery) => void;
};

/** A token this grammar owns (or a ⌘K operator shown as a chip); null leaves it to query.ts. */
function liftToken(tok: Token, ctx: V4QueryContext): Lifted | null {
  const lower = tok.value.toLowerCase();
  const chip = (kind: V4PartKind, label = tok.value) => ({ text: tok.raw, kind, chip: label });
  const kind = lower.startsWith("has:") ? FILE_KINDS[lower.slice(4)] : undefined;
  if (kind && ctx.caps.fileKinds)
    return {
      part: chip("file"),
      apply: (q) => {
        q.fileKinds = [...new Set([...(q.fileKinds ?? []), kind])];
        q.hasAttachment = true;
      },
    };
  const bytes = largerBytes(lower);
  if (bytes !== null && ctx.caps.larger)
    return {
      part: chip("file"),
      apply: (q) => {
        q.largerThanBytes = Math.max(q.largerThanBytes ?? 0, bytes);
        q.hasAttachment = true;
      },
    };
  const place = lower.startsWith("in:") ? PLACES[lower.slice(3)] : undefined;
  if (place && (place === "snoozed" || ctx.caps.setAside))
    return { part: chip("place"), apply: (q) => void (q.place = place) };
  // ⌘K's own: has:attachment is the Files chip, in:sent and folders are chips too.
  if (lower === "has:attachment" || lower === "has:attachments")
    return { part: chip("file", "Files") };
  if (lower.startsWith("in:") && parseMailQuery(tok.value, ctx).words.length === 0)
    return { part: chip("place") };
  return null;
}

/** Two tokens from `i` that make a two-word plain date ("last week"), else one. */
function datePhraseAt(toks: readonly Token[], i: number): { phrase: DatePhrase; used: number } {
  // A quoted word is a word ("today" in quotes searches for it).
  const word = (t: Token | undefined) => (t && !t.raw.includes('"') ? t.value.toLowerCase() : "");
  const one = word(toks[i]);
  const two = `${one} ${word(toks[i + 1])}`;
  if ((DATE_PHRASES as readonly string[]).includes(two))
    return { phrase: two as DatePhrase, used: 2 };
  if ((DATE_PHRASES as readonly string[]).includes(one))
    return { phrase: one as DatePhrase, used: 1 };
  return { phrase: "today", used: 0 };
}

export function parseV4Query(text: string, ctx: V4QueryContext): V4ParsedQuery {
  const toks = tokens(text);
  const parts: V4QueryPart[] = [];
  const rest: string[] = [];
  const applies: ((q: MailSearchQuery) => void)[] = [];
  for (let i = 0; i < toks.length; i++) {
    const date = datePhraseAt(toks, i);
    if (date.used > 0) {
      const range = plainDateRange(date.phrase, ctx.nowMs, ctx.weekStartsOn);
      const raw = toks
        .slice(i, i + date.used)
        .map((t) => t.raw)
        .join(" ");
      parts.push({
        text: raw,
        kind: "date",
        chip: `${date.phrase} (${rangeText(range, ctx.dateOrder)})`,
      });
      applies.push((q) => {
        q.afterMs = Math.max(q.afterMs ?? range.afterMs, range.afterMs);
        q.beforeMs = Math.min(q.beforeMs ?? range.beforeMs, range.beforeMs);
      });
      i += date.used - 1;
      continue;
    }
    const tok = toks[i]!;
    const lifted = liftToken(tok, ctx);
    if (lifted) {
      parts.push(lifted.part);
      if (lifted.apply) applies.push(lifted.apply);
      else rest.push(tok.raw);
      continue;
    }
    parts.push({ text: tok.raw, kind: "word", chip: null });
    rest.push(tok.raw);
  }
  const query = parseMailQuery(rest.join(" "), ctx);
  for (const apply of applies) apply(query);
  const empty =
    isMailQueryEmpty(query) && !query.fileKinds && !query.largerThanBytes && !query.place;
  return {
    query,
    parts,
    filesOnly: parts.length > 0 && parts.every((p) => p.kind === "file"),
    hasDate: parts.some((p) => p.kind === "date"),
    hasFileFilter: parts.some((p) => p.kind === "file"),
    empty,
  };
}

// ── Suggestions as you type (2a:search-suggest) ─────────────────────────────

export type V4Suggestion = {
  id: string;
  label: string;
  /** Quiet words at the right: a plain date's range, Files' operator. */
  hint?: string;
  /** What goes into the query. */
  text: string;
  /** It replaces the whole query (a recent search, Files). */
  whole?: boolean;
  icon?: "history" | "file";
};

export type V4SuggestionGroup = {
  id: "files" | "dates" | "filters" | "recent";
  /** Each row holds one or more options ("has:pdf, has:image, has:attachment"). */
  rows: V4Suggestion[][];
};

/** The word being typed (two for "last w…") and where it starts; "" after a space. */
export function partialOf(text: string): { partial: string; start: number } {
  if (!text || /\s$/.test(text)) return { partial: "", start: text.length };
  const lastStart = text.search(/\S+$/);
  const before = text.slice(0, lastStart).replace(/\s+$/, "");
  const prevStart = before.search(/\S+$/);
  if (prevStart >= 0) {
    const two = `${before.slice(prevStart)} ${text.slice(lastStart)}`.toLowerCase();
    if (DATE_PHRASES.some((p) => p.includes(" ") && p.startsWith(two)))
      return { partial: text.slice(prevStart), start: prevStart };
  }
  return { partial: text.slice(lastStart), start: lastStart };
}

const OPERATOR_HEADS = ["has:", "larger:", "in:"];
const OPTION_WORDS = [
  ...DATE_PHRASES,
  "has:pdf",
  "has:image",
  "has:attachment",
  "larger:5mb",
  "in:set-aside",
  "in:snoozed",
  "in:sent",
];

/**
 * The text a search runs while you type: a word that is only the start of a date or a
 * filter ("last", "has:p") waits until it's finished or picked, so the results under
 * the suggestions stay those of what's already typed (2a:search-suggest).
 */
export function settledText(text: string): string {
  const { partial, start } = partialOf(text);
  const p = partial.toLowerCase();
  const unfinished = !!p && OPTION_WORDS.some((w) => w.startsWith(p) && w !== p);
  return unfinished ? text.slice(0, start) : text;
}
const RECENT_SHOWN = 3;

function filterRows(caps: V4SearchCaps): V4Suggestion[][] {
  const opt = (text: string): V4Suggestion => ({ id: text, label: text, text });
  return [
    [...(caps.fileKinds ? [opt("has:pdf"), opt("has:image")] : []), opt("has:attachment")],
    caps.larger ? [opt("larger:5mb")] : [],
    [...(caps.setAside ? [opt("in:set-aside")] : []), opt("in:snoozed"), opt("in:sent")],
  ];
}

export function v4Suggestions(
  text: string,
  ctx: V4QueryContext,
  recents: readonly string[],
): { groups: V4SuggestionGroup[]; active: number | null } {
  const { partial } = partialOf(text);
  const p = partial.toLowerCase();
  const present = new Set(tokens(text).map((t) => t.value.toLowerCase()));
  const groups: V4SuggestionGroup[] = [];
  if (!text.trim())
    groups.push({
      id: "files",
      rows: [
        [
          {
            id: "files",
            label: "Files",
            hint: "has:attachment",
            text: "has:attachment",
            whole: true,
            icon: "file",
          },
        ],
      ],
    });
  // Two dates at most, as drawn ("last" offers last week and last month).
  const dates = (
    p
      ? DATE_PHRASES.filter((d) => d.startsWith(p)).slice(0, 2)
      : (["last week", "last month"] as const)
  ).map((d): V4Suggestion => ({
    id: d,
    label: d,
    hint: rangeText(plainDateRange(d, ctx.nowMs, ctx.weekStartsOn), ctx.dateOrder),
    text: d,
  }));
  if (dates.length > 0) groups.push({ id: "dates", rows: dates.map((d) => [d]) });
  const narrowed = !!p && OPERATOR_HEADS.some((op) => op.startsWith(p) || p.startsWith(op));
  const rows = filterRows(ctx.caps)
    .map((row) => row.filter((o) => !present.has(o.text) && (!narrowed || o.text.startsWith(p))))
    .filter((row) => row.length > 0);
  if (rows.length > 0) groups.push({ id: "filters", rows });
  const now = text.trim().toLowerCase();
  const recent = recents
    .filter((r) => r.trim().toLowerCase() !== now)
    .slice(0, RECENT_SHOWN)
    .map((r): V4Suggestion => ({
      id: `recent:${r}`,
      label: r,
      text: r,
      whole: true,
      icon: "history",
    }));
  if (recent.length > 0) groups.push({ id: "recent", rows: recent.map((r) => [r]) });
  // The word being typed starts an option: it is highlighted, so ↵ takes it.
  const flat = flatSuggestions(groups);
  // The highlight needs a clear start: four letters of a date ("last"), or a filter's
  // colon ("has:"); a finished word ("last month") highlights nothing, so ↵ runs it.
  const clear = (s: V4Suggestion) => (s.text.includes(":") ? p.includes(":") : p.length >= 4);
  const hit = p
    ? flat.findIndex(
        (s) => !s.whole && s.text.toLowerCase().startsWith(p) && s.text !== p && clear(s),
      )
    : -1;
  return { groups, active: hit >= 0 ? hit : null };
}

export function flatSuggestions(groups: readonly V4SuggestionGroup[]): V4Suggestion[] {
  return groups.flatMap((g) => g.rows.flat());
}

/** The query after picking `s`: it finishes the word being typed, or joins the end. */
export function applySuggestion(text: string, s: V4Suggestion): string {
  if (s.whole) return `${s.text} `;
  const { partial, start } = partialOf(text);
  if (partial && s.text.toLowerCase().startsWith(partial.toLowerCase()))
    return `${text.slice(0, start)}${s.text} `;
  const head = text.replace(/\s+$/, "");
  return `${head}${head ? " " : ""}${s.text} `;
}

// ── No results (#search-empty) ──────────────────────────────────────────────

/** US and UK spellings, both ways: "harbor crops" offers "harbour crops". */
const SPELLINGS: Record<string, string> = {
  harbor: "harbour",
  color: "colour",
  center: "centre",
  favorite: "favourite",
  gray: "grey",
  organize: "organise",
  catalog: "catalogue",
  analyze: "analyse",
  theater: "theatre",
  license: "licence",
  neighbor: "neighbour",
};
const SPELLING_PAIRS = new Map<string, string>([
  ...Object.entries(SPELLINGS),
  ...Object.entries(SPELLINGS).map(([a, b]) => [b, a] as [string, string]),
]);

const joinParts = (parts: readonly V4QueryPart[]) => parts.map((p) => p.text).join(" ");

/**
 * "Try one of these:" for a search that found nothing, at most three, each a query
 * of its own: the other spelling of a word, then a date, then a file filter. With
 * two or more plain words the date and file ones drop the first word (wider), as
 * drawn ("harbor crops" → "crops last month", "crops has:image").
 */
export function v4Alternatives(text: string, ctx: V4QueryContext): string[] {
  const { parts } = parseV4Query(text, ctx);
  const out: string[] = [];
  const spelled = parts.map((p) => {
    if (p.kind !== "word") return p;
    const other = SPELLING_PAIRS.get(p.text.toLowerCase());
    return other ? { ...p, text: other } : p;
  });
  if (spelled.some((p, i) => p !== parts[i])) out.push(joinParts(spelled));
  const words = parts.filter((p) => p.kind === "word" && !p.text.includes(":"));
  const first = words.length >= 2 ? words[0] : undefined;
  const base = parts.filter((p) => p !== first);
  const baseText = joinParts(base);
  out.push(
    parts.some((p) => p.kind === "date")
      ? joinParts(parts.filter((p) => p.kind !== "date"))
      : `${baseText} last month`.trim(),
  );
  out.push(
    parts.some((p) => p.kind === "file")
      ? joinParts(parts.filter((p) => p.kind !== "file"))
      : `${baseText} ${ctx.caps.fileKinds ? "has:image" : "has:attachment"}`.trim(),
  );
  const now = text.trim().toLowerCase();
  return [...new Set(out.map((s) => s.trim()))]
    .filter((s) => s && s.toLowerCase() !== now)
    .slice(0, 3);
}

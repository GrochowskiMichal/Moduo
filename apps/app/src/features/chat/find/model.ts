// Chat search's pure half (CV-19, spec §13): the snippet's marks, Polish
// without diacritics for names, the FilterBar's from · in · has a file · date
// and how they travel in the link, paging, and the find bar's stepping. The
// words themselves are matched by the server (`chat_search`); people are found
// here, through the member list, never through message text.

import type { FilterCondition, FilterDimension } from "@/components/ui/filter-model";
import { formatDate } from "@/lib/time-format";

import type { ChatSearchHit, ChatSearchQuery } from "../model";

/** The server marks a match with U+E000 … U+E001 (never HTML). */
export const MARK_START = "";
export const MARK_END = "";

export type SnippetPart = { text: string; hit: boolean };

/** Splits a snippet into plain and matched runs; stray marks are dropped. */
export function splitSnippet(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let hit = false;
  let run = "";
  const push = () => {
    if (!run) return;
    const last = parts[parts.length - 1];
    if (last && last.hit === hit) last.text += run;
    else parts.push({ text: run, hit });
    run = "";
  };
  for (const ch of snippet) {
    if (ch === MARK_START || ch === MARK_END) {
      push();
      hit = ch === MARK_START;
    } else {
      run += ch;
    }
  }
  push();
  return parts;
}

/** Lower case without diacritics: "Łukasz Żółw" → "lukasz zolw" (ł doesn't decompose). */
export function foldText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[łŁ]/g, "l").toLowerCase();
}

/** People whose name has every typed word at a word's start, diacritics ignored. */
export function matchPeople<P extends { name: string }>(people: readonly P[], query: string): P[] {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return people.filter((p) => {
    const name = foldText(p.name).split(/[\s\-.]+/);
    return words.every((w) => name.some((part) => part.startsWith(w)));
  });
}

// ── The words ───────────────────────────────────────────────────────────────

/**
 * Whether the words name something to find: a query of negated words only
 * ("-standup", `-"stand up"`) needs no word, so it would list every message.
 * The server returns nothing for it (`chat__search_query`); the surfaces say
 * "type something to search for" instead of asking.
 */
export function hasSearchableWords(query: string): boolean {
  // As websearch reads it: "or" joins two terms only between them; first or last
  // ("or", "-standup or") it is the word itself.
  const tokens = query
    .replace(/(^|\s)-"[^"]*"?/g, " -phrase ")
    .split(/\s+/)
    .filter(Boolean);
  let afterTerm = false;
  for (const [i, token] of tokens.entries()) {
    if (/^or$/i.test(token) && afterTerm && i < tokens.length - 1) {
      afterTerm = false;
      continue;
    }
    if (token.startsWith("-")) {
      afterTerm = true;
      continue;
    }
    if (/[\p{L}\p{N}]/u.test(token)) return true;
  }
  return false;
}

/** Every conversation the "in" filter offers: everything you can read right now —
 *  yours (starred or not, direct messages included), public channels you haven't
 *  joined, and archived channels. The store holds only conversations you can read. */
export function inFilterConversations(
  channels: Readonly<Record<string, { id: string }>>,
  titleOf: (id: string) => string,
): { id: string; label: string }[] {
  return Object.values(channels)
    .map((c) => ({ id: c.id, label: titleOf(c.id) }))
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label, undefined, { sensitivity: "base" }) ||
        a.id.localeCompare(b.id),
    );
}

/**
 * What the search box shows when the link's words change. Typing writes the
 * link a beat later, so an older value of the box arrives while newer keys are
 * already in it: an echo of what was typed (in `pending`, oldest first) keeps
 * the box; anything else came from outside (back/forward, "See all") and
 * replaces it. Drops the echoes it has seen from `pending`.
 */
export function reconcileTyped(current: string, fromLink: string, pending: string[]): string {
  // The link echoes in order, so the oldest matching value is this echo.
  const i = pending.indexOf(fromLink);
  if (i >= 0) {
    pending.splice(0, i + 1);
    return current;
  }
  if (fromLink === current) {
    pending.length = 0;
    return current;
  }
  pending.length = 0;
  return fromLink;
}

// ── The FilterBar: from · in · has a file · date ─────────────────────────────

export const DATE_RANGES = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Past 7 days" },
  { value: "30d", label: "Past 30 days" },
  { value: "365d", label: "Past year" },
] as const;
type DatePreset = (typeof DATE_RANGES)[number]["value"];
/** A preset, or days you picked (CF-9): "2026-11-01..2026-11-30", both local days, both kept. */
export type DateRange = DatePreset | `${string}..${string}`;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A local day "2026-11-01" as its midnight, or null when it isn't a real day. */
function localDay(text: string): Date | null {
  const m = DAY.exec(text);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getDate() === Number(m[3]) && d.getMonth() === Number(m[2]) - 1 ? d : null;
}

/** The two days of a range you picked, or null for a preset or anything malformed. */
export function pickedDays(range: unknown): { from: Date; to: Date } | null {
  if (typeof range !== "string") return null;
  const [a, b, ...rest] = range.split("..");
  if (rest.length > 0 || !a || !b) return null;
  const from = localDay(a);
  const to = localDay(b);
  return from && to && from <= to ? { from, to } : null;
}

export function isDateRange(v: unknown): v is DateRange {
  return DATE_RANGES.some((r) => r.value === v) || pickedDays(v) !== null;
}

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The link's value for days you picked (in either order); one day is a range of one. */
export function pickedRange(a: Date, b: Date = a): DateRange {
  const [from, to] = a <= b ? [a, b] : [b, a];
  return `${dayKey(from)}..${dayKey(to)}`;
}

/** How a date filter reads on its chip: a preset's words, or "Nov 1 to Nov 30" ("Nov 1" for one day). */
export function dateRangeLabel(range: DateRange, now: Date = new Date()): string {
  const preset = DATE_RANGES.find((r) => r.value === range);
  if (preset) return preset.label;
  const days = pickedDays(range);
  if (!days) return range;
  const from = formatDate(days.from, now);
  const to = formatDate(days.to, now);
  return from === to ? from : `${from} to ${to}`;
}

/** The first instant a date filter keeps (local midnight for "Today" and a picked day). */
export function dateRangeStart(range: DateRange, now: Date): string {
  return dateBounds(range, now).after;
}

/** What a date filter keeps: from `after` (inclusive) up to `until` (exclusive; null is now). */
export function dateBounds(range: DateRange, now: Date): { after: string; until: string | null } {
  const days = pickedDays(range);
  if (days) {
    const end = new Date(days.to);
    end.setDate(end.getDate() + 1);
    return { after: days.from.toISOString(), until: end.toISOString() };
  }
  if (range === "today") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return { after: d.toISOString(), until: null };
  }
  const n = range === "7d" ? 7 : range === "30d" ? 30 : 365;
  return { after: new Date(now.getTime() - n * 86_400_000).toISOString(), until: null };
}

/** What the link holds of Chat's Search (`/chat?view=search&q=…`). */
export type SearchParams = {
  q?: string;
  from?: string;
  in?: string;
  file?: "1";
  date?: DateRange;
};

export const FILTER_FROM = "from";
export const FILTER_IN = "in";
export const FILTER_FILE = "file";
export const FILTER_DATE = "date";

export function conditionsFromParams(p: SearchParams): FilterCondition[] {
  const out: FilterCondition[] = [];
  if (p.from) out.push({ dimension: FILTER_FROM, operator: "is", values: [p.from] });
  if (p.in) out.push({ dimension: FILTER_IN, operator: "is", values: [p.in] });
  if (p.file) out.push({ dimension: FILTER_FILE, operator: "is", values: ["yes"] });
  if (p.date) out.push({ dimension: FILTER_DATE, operator: "is", values: [p.date] });
  return out;
}

/** The link's filters from the bar's conditions (one value each: the server takes one). */
export function paramsFromConditions(conditions: readonly FilterCondition[]): SearchParams {
  const first = (id: string) =>
    conditions.find((c) => c.dimension === id && c.operator === "is")?.values[0];
  const date = first(FILTER_DATE);
  return {
    ...(first(FILTER_FROM) ? { from: first(FILTER_FROM) } : {}),
    ...(first(FILTER_IN) ? { in: first(FILTER_IN) } : {}),
    ...(first(FILTER_FILE) === "yes" ? { file: "1" as const } : {}),
    ...(isDateRange(date) ? { date } : {}),
  };
}

/** The Date options: the presets, and the days you picked when that is the filter now. */
function dateOptions(current: DateRange | undefined) {
  const options: { value: string; label: string }[] = DATE_RANGES.map((r) => ({
    value: r.value,
    label: r.label,
  }));
  if (current && pickedDays(current)) {
    options.push({ value: current, label: dateRangeLabel(current) });
  }
  return options;
}

/** The dimensions the bar offers: each is one pick and "is" (the server takes one value). */
export function searchDimensions(args: {
  people: readonly { userId: string; name: string }[];
  conversations: readonly { id: string; label: string }[];
  /** The date filter now: days you picked get their own option (CF-9). */
  date?: DateRange;
}): FilterDimension[] {
  return [
    {
      id: FILTER_FROM,
      label: "From",
      operators: ["is"],
      multiple: false,
      options: args.people.map((p) => ({
        value: p.userId,
        label: p.name,
        keywords: [foldText(p.name)],
      })),
    },
    {
      id: FILTER_IN,
      label: "In",
      operators: ["is"],
      multiple: false,
      options: args.conversations.map((c) => ({
        value: c.id,
        label: c.label,
        keywords: [foldText(c.label)],
      })),
    },
    {
      id: FILTER_FILE,
      label: "Has a file",
      operators: ["is"],
      multiple: false,
      options: [{ value: "yes", label: "Yes" }],
    },
    {
      id: FILTER_DATE,
      label: "Date",
      operators: ["is"],
      multiple: false,
      options: dateOptions(args.date),
    },
  ];
}

/** The server call for the link's words and filters. */
export function searchQuery(
  workspaceId: string,
  p: SearchParams,
  now: Date,
): Omit<ChatSearchQuery, "before" | "limit"> {
  const bounds = p.date ? dateBounds(p.date, now) : null;
  return {
    workspaceId,
    query: (p.q ?? "").trim(),
    channelId: p.in ?? null,
    fromId: p.from ?? null,
    after: bounds?.after ?? null,
    until: bounds?.until ?? null,
    hasFile: p.file === "1",
  };
}

// ── Reopening ───────────────────────────────────────────────────────────────

/** The last words and filters of Chat's Search, per person and workspace, for
 *  this tab. Cleared on sign-out (`forgetSearches`), so the next person to sign
 *  in on this device never reopens someone else's words. */
const lastSearch = new Map<string, SearchParams>();

const searchSlot = (userId: string, workspaceId: string) => `${userId}\u0000${workspaceId}`;

/** Note what Chat's Search shows (called whenever its link changes). */
export function rememberSearch(userId: string, workspaceId: string, p: SearchParams): void {
  lastSearch.set(searchSlot(userId, workspaceId), { ...p });
}

/** What the bottom bar's Search reopens: what is on screen, else the last search. */
export function reopenSearch(
  userId: string | null,
  workspaceId: string | null,
  onScreen: SearchParams | null,
): SearchParams {
  if (onScreen) return onScreen;
  if (!userId || !workspaceId) return {};
  return lastSearch.get(searchSlot(userId, workspaceId)) ?? {};
}

/** Forget every remembered search (sign-out). */
export function forgetSearches(): void {
  lastSearch.clear();
}

// ── Paging and stepping ─────────────────────────────────────────────────────

/** A page holds at most this many; a full page means there may be more. */
export const SEARCH_PAGE = 50;

/** Appends an older page, dropping anything already shown. */
export function appendPage(shown: readonly ChatSearchHit[], page: readonly ChatSearchHit[]) {
  const seen = new Set(shown.map((h) => h.messageId));
  return [...shown, ...page.filter((h) => !seen.has(h.messageId))];
}

/** The key the next page starts below. */
export function pageCursor(shown: readonly ChatSearchHit[]) {
  const last = shown[shown.length - 1];
  return last ? { createdAt: last.createdAt, messageId: last.messageId } : null;
}

/** The find bar steps through hits newest first: "up" is older (further back). */
export function stepFind(index: number, count: number, direction: "older" | "newer"): number {
  if (count === 0) return -1;
  if (index < 0) return 0;
  return direction === "older" ? Math.min(count - 1, index + 1) : Math.max(0, index - 1);
}

/** "2 of 3"; a full page reads "2 of 50+". */
export function findPosition(index: number, count: number, full: boolean): string {
  if (count === 0) return "No matches";
  return `${index + 1} of ${count}${full ? "+" : ""}`;
}

// What Mail v4's search says and how it groups (specs/mail-v4.md §10; #search,
// 2a:search-loading, 2a:search-offline, 2a:search-long), as pure functions.

import type { MailAccount, MailAttachment } from "@/lib/runtime.types.mail-engine";

import { v4Alternatives, type V4ParsedQuery } from "../search/v4-query";
import { attachmentType } from "../views/attachments-model";
import { itemThread, type V4Item } from "./list-model";

const fmt = (n: number) => n.toLocaleString("en-US");

/** "4 results from all accounts on this computer" (one account: by its name). */
export function resultsLine(n: number, from: string | null): string {
  return `${fmt(n)} ${n === 1 ? "result" : "results"} from ${from ?? "all accounts"} on this computer`;
}

/** "2,000 results, newest first"; past the most a search lists, "More than 2,000". */
export function longLine(n: number, more: boolean): string {
  return more ? `More than ${fmt(n)} results, newest first` : `${fmt(n)} results, newest first`;
}

/** "3 results among the newest 500": a place's rows kept from a read cut short (S2). */
export function narrowedLine(n: number, from: number): string {
  return `${fmt(n)} ${n === 1 ? "result" : "results"} among the newest ${fmt(from)}`;
}

/** A search that failed: "Couldn't search. Try again." with Retry (S11). */
export const SEARCH_FAILED_LINE = "Couldn't search. Try again.";

/** "Searching… 2 so far" while results stream in. */
export function streamingLine(n: number): string {
  return n > 0 ? `Searching… ${fmt(n)} so far` : "Searching…";
}

const HISTORY_WORDS: Record<string, string> = {
  threeMonths: "90 days",
  sixMonths: "6 months",
  twelveMonths: "12 months",
  twoYears: "2 years",
};

/**
 * Offline: "Offline. Searching what's on this computer. Mail older than 90 days on Home
 * isn't here yet." Each account keeping only part of its history is named with its
 * depth; with all of it here the second sentence goes.
 */
export function offlineSearchLine(accounts: readonly MailAccount[]): string {
  const partial = accounts
    .filter((a) => a.historyDepth && HISTORY_WORDS[a.historyDepth])
    .map((a) => `${HISTORY_WORDS[a.historyDepth!]} on ${a.displayName || a.address}`);
  const head = "Offline. Searching what's on this computer.";
  if (partial.length === 0) return head;
  const list =
    partial.length === 1
      ? partial[0]
      : `${partial.slice(0, -1).join(", ")} and ${partial[partial.length - 1]}`;
  return `${head} Mail older than ${list} isn't here yet.`;
}

const monthLabel = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(ms));

/** Long results by month, newest first: each month's header with its count. */
export function withMonthHeads(items: readonly V4Item[]): V4Item[] {
  const keyOf = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${d.getMonth()}`;
  };
  const counts = new Map<string, number>();
  const msOf = (it: V4Item) =>
    it.kind === "row"
      ? it.row.lastDateMs
      : it.kind === "group"
        ? (it.group.rows[0]?.lastDateMs ?? 0)
        : null;
  for (const it of items) {
    const ms = msOf(it);
    if (ms !== null) counts.set(keyOf(ms), (counts.get(keyOf(ms)) ?? 0) + 1);
  }
  const out: V4Item[] = [];
  let current: string | null = null;
  for (const it of items) {
    const ms = msOf(it);
    if (ms !== null && itemThread(it)) {
      const k = keyOf(ms);
      if (k !== current) {
        current = k;
        out.push({
          kind: "month",
          key: `month:${k}`,
          label: monthLabel(ms),
          count: counts.get(k) ?? 0,
        });
      }
    }
    out.push(it);
  }
  return out;
}

const IMAGE_EXT = /\.(jpe?g|png|gif|heic|webp|tiff?|bmp)$/i;

/** A file's kind as `has:` names it, by its type or, failing that, its name. */
export function fileKind(a: Pick<MailAttachment, "mime" | "filename">): "pdf" | "image" | null {
  const type = attachmentType(a);
  if (type === "pdfs") return "pdf";
  return type === "images" || IMAGE_EXT.test(a.filename) ? "image" : null;
}

const tokensOf = (q: string) => q.trim().split(/\s+/).filter(Boolean);
const join = (parts: readonly { text: string }[]) => parts.map((p) => p.text).join(" ");

/** The query spelled the other way ("harbour crops"), from v4's alternatives, if any. */
function respelled(text: string, alts: readonly string[]): string | null {
  const now = tokensOf(text);
  for (const alt of alts) {
    const next = tokensOf(alt);
    if (next.length !== now.length) continue;
    const changed = next.filter((t, i) => t !== now[i]);
    const words = next.every(
      (t, i) => t === now[i] || (!t.includes(":") && !now[i]!.includes(":")),
    );
    if (changed.length > 0 && words) return alt;
  }
  return null;
}

/**
 * What to try when nothing matched (D12): only moves that can find more than
 * nothing. The other spelling, then search everywhere (without its place), without
 * the date, without the file filter, then a word dropped. At most three.
 */
export function broaderSearches(text: string, parsed: V4ParsedQuery, alternatives: string[]) {
  const { parts } = parsed;
  const out: string[] = [];
  const spelled = respelled(text, alternatives);
  if (spelled) out.push(spelled);
  const without = (kind: string) =>
    parts.some((p) => p.kind === kind) ? join(parts.filter((p) => p.kind !== kind)) : null;
  for (const kind of ["place", "date", "file"]) {
    const next = without(kind);
    if (next !== null) out.push(next);
  }
  const words = parts.filter((p) => p.kind === "word" && !p.text.includes(":"));
  if (words.length >= 2) {
    out.push(join(parts.filter((p) => p !== words[0])));
    out.push(join(parts.filter((p) => p !== words[words.length - 1])));
  }
  const now = text.trim().toLowerCase();
  return [...new Set(out.map((q) => q.trim()))]
    .filter((q) => q && q.toLowerCase() !== now)
    .slice(0, 3);
}

/** The broadening alternatives for `text` (reads v4's spelling pairs). */
export function noResultsAlternatives(
  text: string,
  parsed: V4ParsedQuery,
  ctx: Parameters<typeof v4Alternatives>[1],
): string[] {
  return broaderSearches(text, parsed, v4Alternatives(text, ctx));
}

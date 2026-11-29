// What Mail v4's search says and how it groups (specs/mail-v4.md §10; #search,
// 2a:search-loading, 2a:search-offline, 2a:search-long), as pure functions.

import type { MailAccount, MailAttachment } from "@/lib/runtime.types.mail-engine";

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

/** "Searching… 2 so far" while results stream in. */
export function streamingLine(n: number): string {
  return n > 0 ? `Searching… ${fmt(n)} so far` : "Searching…";
}

const HISTORY_WORDS: Record<string, string> = {
  threeMonths: "90 days",
  sixMonths: "6 months",
  twelveMonths: "12 months",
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

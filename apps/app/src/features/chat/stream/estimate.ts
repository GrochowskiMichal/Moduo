// The stream's sizes before measuring (CV-7a): a row's estimated height, and
// the measured heights per conversation and density (the measurement cache),
// so switching back is instant. Split out of `message-stream.tsx` (size ratchet).

import { fileHintsOf, filesHeight } from "../files/shape-hints";
import type { StreamItem } from "../timeline";

export type StreamRow =
  StreamItem | { type: "intro"; key: "intro" } | { type: "tail"; key: `tail:${string}` };

/**
 * The rows with the intro before the oldest and the tail (CF-8's scheduled
 * messages) after the newest. The tail's key names the row before it: the
 * virtualizer follows an append only when the last row's key changes.
 */
export function withEnds(items: StreamItem[], intro: boolean, tail: boolean): StreamRow[] {
  const rows: StreamRow[] = intro ? [{ type: "intro", key: "intro" }, ...items] : items;
  return tail ? [...rows, { type: "tail", key: `tail:${rows.at(-1)?.key ?? ""}` }] : rows;
}

/** Measured heights per conversation and density (the measurement cache). */
export const sizeCache = new Map<string, Map<string, number>>();
const SIZE_CACHE_CONVERSATIONS = 30;

export function rememberSizes(key: string, sizes: Map<string, number>): void {
  sizeCache.delete(key);
  sizeCache.set(key, sizes);
  if (sizeCache.size > SIZE_CACHE_CONVERSATIONS) {
    const oldest = sizeCache.keys().next().value;
    if (oldest !== undefined) sizeCache.delete(oldest);
  }
}

/** Load the next page when the reader is this close to an edge. */
export const EDGE_PX = 600;
/** "At the end": within this of the bottom (spike 1's scrollEndThreshold). */
export const END_PX = 80;
/**
 * The stream's fixed virtualizer options: it opens at and follows the end, with
 * 8 px under the newest message, inside the scroller, so it never touches the composer.
 */
export const STREAM_VIRTUAL = {
  overscan: 6,
  paddingEnd: 8,
  anchorTo: "end",
  scrollEndThreshold: END_PX,
  useFlushSync: true,
} as const;
/** How long a jump's target stays lit. */
export const TARGET_MS = 2500;

export function estimate(row: StreamRow | undefined): number {
  if (!row) return 40;
  switch (row.type) {
    case "intro":
      return 120;
    case "tail":
      return 72;
    case "day":
      return 42;
    case "new":
      return 36;
    case "event":
      return 30;
    case "deleted":
      return 58;
    default: {
      const m = row.message;
      const lines = Math.max(1, Math.ceil(m.body.length / 90)) + (m.body.match(/\n/g)?.length ?? 0);
      let h = 6 + lines * 22.5;
      if (row.first) h += 18 + 23;
      if (Object.keys(m.reactions).length > 0) h += 30;
      if (m.replyCount > 0) h += 32;
      if (m.replyToId && !row.inRun) h += 20;
      // CV-9, U3: the files' own boxes when their shapes are known, else one media box.
      if ((m.fileCount ?? 0) > 0) h += filesHeight(fileHintsOf(m.id));
      if (m.sendState === "failed" || m.sendState === "waiting") h += 30;
      return Math.round(h);
    }
  }
}

/** The first message under the "New" pill (drawn for the eye only): its article's name says "New". */
export function freshKeyOf(rows: readonly StreamRow[]): string | undefined {
  const at = rows.findIndex((r) => r.type === "new");
  return at >= 0 ? rows[at + 1]?.key : undefined;
}

/** The density the rows are sized for (a size cache is kept per density). */
export function currentDensity(): string {
  if (typeof document === "undefined") return "comfortable";
  return document.documentElement.dataset.density ?? "comfortable";
}

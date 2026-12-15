// ↑ in Search's empty line brings back earlier searches (call 27, AC15; Assumption 12).
// Search always opens fresh; what you searched is kept on this computer for the signed-in
// person only (Mail v4's person-key store), newest first, 20 at most, and never synced:
// search text is private and cheap to lose. Mail v4's own recent searches
// (features/email/v4/recent-searches.ts) move onto this list when SN-14 retires the palette.

import { readPerson, writePerson } from "../../../../features/email/v4/person-key";

const KEY = "moduo:bar:searches";
/** Searches kept, at most. */
export const HISTORY_CAP = 20;

export function readHistory(userId: string | null): string[] {
  const raw = readPerson(KEY, userId);
  return Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string").slice(0, HISTORY_CAP)
    : [];
}

/** Puts a search at the top (once, case aside). One character is no search. */
export function rememberBarSearch(userId: string | null, query: string): void {
  const q = query.trim().replace(/\s+/g, " ");
  if (q.length < 2 || !userId) return;
  const rest = readHistory(userId).filter((r) => r.toLowerCase() !== q.toLowerCase());
  writePerson(KEY, userId, [q, ...rest].slice(0, HISTORY_CAP));
}

/**
 * One press of ↑ (step 1) or ↓ (step −1) through the history, from `at` (−1 = the line is
 * yours, not recalled). Returns the next place and the text to show, or null when there is
 * nothing further that way (↓ past the newest gives the empty line back).
 */
export function stepHistory(
  history: readonly string[],
  at: number,
  step: 1 | -1,
): { at: number; text: string } | null {
  const next = at + step;
  if (next < -1 || next >= history.length) return null;
  return { at: next, text: next === -1 ? "" : (history[next] ?? "") };
}

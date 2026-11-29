// Mail v4's recent searches (2a:search-suggest): the last few searches you ran, kept on
// this device for the signed-in person only (person-key.ts), newest first, capped. Read as
// text and shown as text. Not cleared on account deletion yet (specs/mail-v4.md, Engine and
// server lane).

import { readPerson, writePerson } from "./person-key";

const KEY = "moduo:mail:recent-searches";
/** Searches kept, at most. */
export const RECENT_SEARCH_CAP = 8;

export function readRecentSearches(userId: string | null): string[] {
  const raw = readPerson(KEY, userId);
  return Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string").slice(0, RECENT_SEARCH_CAP)
    : [];
}

/** Puts a search you ran at the top (once, case aside). */
export function rememberSearch(userId: string | null, query: string): void {
  const q = query.trim().replace(/\s+/g, " ");
  if (!q || !userId) return;
  const rest = readRecentSearches(userId).filter((r) => r.toLowerCase() !== q.toLowerCase());
  writePerson(KEY, userId, [q, ...rest].slice(0, RECENT_SEARCH_CAP));
}

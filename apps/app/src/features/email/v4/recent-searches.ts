// Mail v4's recent searches (2a:search-suggest): the last few searches you ran, kept on
// this device only (localStorage), newest first, capped. Read as text and shown as text.
// Not cleared on account deletion yet (specs/mail-v4.md, Engine and server lane).

const KEY = "moduo:mail:recent-searches";
/** Searches kept, at most. */
export const RECENT_SEARCH_CAP = 8;

export function readRecentSearches(): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw)
      ? raw.filter((x): x is string => typeof x === "string").slice(0, RECENT_SEARCH_CAP)
      : [];
  } catch {
    return [];
  }
}

/** Puts a search you ran at the top (once, case aside). */
export function rememberSearch(query: string): void {
  const q = query.trim().replace(/\s+/g, " ");
  if (!q) return;
  const rest = readRecentSearches().filter((r) => r.toLowerCase() !== q.toLowerCase());
  try {
    window.localStorage.setItem(KEY, JSON.stringify([q, ...rest].slice(0, RECENT_SEARCH_CAP)));
  } catch {
    /* storage off: nothing remembered */
  }
}

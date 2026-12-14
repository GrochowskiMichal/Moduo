// MR-13 — Mail's one way into search: ⌘K on the Email chip (AC32).

import { dispatchOpenPalette } from "../../../components/app/global-command-palette";

export function openMailSearch(query?: string): void {
  dispatchOpenPalette({ chip: "email", ...(query !== undefined ? { query } : {}) });
}

// SN-3: the bar's "See all in Email" opens Mail v4's own search page on the
// query. Mail may not be mounted yet (the bar navigates first), so the query
// waits here until Mail takes it.
const MAIL_SEARCH_PAGE_EVENT = "moduo:mail:search-page";
let pendingPageQuery: string | null = null;

export function openMailSearchPage(query: string): void {
  pendingPageQuery = query;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MAIL_SEARCH_PAGE_EVENT));
}

/** Mail v4 takes a waiting "See all in Email" query, now and whenever one comes. */
export function onMailSearchPage(take: (query: string) => void): () => void {
  const drain = () => {
    if (pendingPageQuery === null) return;
    const q = pendingPageQuery;
    pendingPageQuery = null;
    take(q);
  };
  drain();
  if (typeof window === "undefined") return () => {};
  window.addEventListener(MAIL_SEARCH_PAGE_EVENT, drain);
  return () => window.removeEventListener(MAIL_SEARCH_PAGE_EVENT, drain);
}

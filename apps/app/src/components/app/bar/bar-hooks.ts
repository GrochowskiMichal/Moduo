// The bar's small behaviours (SN-3): holding the number key, rows that stay put under the
// highlight, and the result count said to screen readers.

import type { SearchAllRow } from "@contracts/search";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  type FindView,
  keepAboveHighlight,
  mergeEverywhereBelow,
  rowKey,
  viewRows,
} from "./find/find-view";

/** Holding the number key this long shows the numbers (#find-hold). */
export const HOLD_MS = 350;
/** The result count is said once the list has settled this long. */
const ANNOUNCE_MS = 500;

const HELD: Record<string, "metaKey" | "ctrlKey" | "altKey"> = {
  Meta: "metaKey",
  Control: "ctrlKey",
  Alt: "altKey",
};

/**
 * Holding `key` (⌘, Ctrl, or ⌥ in the browser) for 350 ms shows the numbers; letting go,
 * pressing a key without it, leaving the window or switching away hides them. A key pressed
 * with it still down (⌘K opening the bar, ⌘3) starts the 350 ms again, so ⌘K then a long
 * hold shows them. Mounted with the bar's root, so it sees the ⌘ that opened it.
 */
export function useHoldNumbers(key: string): boolean {
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      timer = undefined;
      setHolding(false);
    };
    const start = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setHolding(true), HOLD_MS);
    };
    const flag = HELD[key];
    const down = (e: KeyboardEvent) => {
      if (e.key === key) {
        if (!e.repeat && timer === undefined) start();
        return;
      }
      if (flag && e[flag]) start();
      else {
        clearTimeout(timer);
        timer = undefined;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === key) stop();
    };
    const hidden = () => {
      if (document.visibilityState !== "visible") stop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [key]);
  return holding;
}

function sameRows(a: readonly SearchAllRow[], b: readonly SearchAllRow[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    return y !== undefined && rowKey(x) === rowKey(y);
  });
}

type Held = { key: string; src: SearchAllRow[]; rows: SearchAllRow[] };

/**
 * Late results never move the highlighted row (AC17): the same search (`searchKey`: query,
 * scope and filters) keeps its rows down to the highlight; a new search shows as it came.
 * The first row is highlighted whenever it changes.
 */
export function useStableRows(
  next: SearchAllRow[],
  searchKey: string,
  selected: string,
  setSelected: (value: string) => void,
): SearchAllRow[] {
  const [held, setHeld] = useState<Held>({ key: "", src: [], rows: [] });
  let rows = held.rows;
  if (next !== held.src && !sameRows(next, held.src)) {
    const same = held.key === searchKey;
    rows = same ? keepAboveHighlight(held.rows, next, rowKey, selected || null) : next;
    setHeld({ key: searchKey, src: next, rows });
  }
  // The highlight lives on the bar (cmdk's value): set it after the draw, before paint.
  const firstKey = rows[0] ? rowKey(rows[0]) : null;
  const seenFirst = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (firstKey === seenFirst.current) return;
    seenFirst.current = firstKey;
    if (firstKey) setSelected(firstKey);
  }, [firstKey, setSelected]);
  return rows;
}

/** Whether `next` keeps every row down to the highlight where `prev` had it. */
function keepsHighlight(prev: string[], next: string[], selected: string): boolean {
  const at = prev.indexOf(selected);
  if (at <= 0) return true;
  return next.indexOf(selected) === at && prev.slice(0, at).every((k, i) => next[i] === k);
}

/**
 * Everywhere's groups and Top result are rebuilt from each answer, so a late one (Mail on
 * this computer) could push rows in above the highlight. For the same search, an answer that
 * would move them is drawn below the highlighted row's group instead (AC17), until the
 * highlight goes back to the first row.
 */
export function useHeldEverywhere(next: FindView, searchKey: string, selected: string): FindView {
  const [held, setHeld] = useState<{ key: string; view: FindView }>({ key: "", view: next });
  if (next.kind !== "everywhere" || held.view === next) return next;
  const was = viewRows(held.view).map(rowKey);
  const now = viewRows(next).map(rowKey);
  const sameSearch = held.key === searchKey && held.view.kind === "everywhere";
  if (sameSearch && was.length === now.length && was.every((k, i) => now[i] === k)) return next;
  if (sameSearch && held.view.kind === "everywhere" && !keepsHighlight(was, now, selected)) {
    return mergeEverywhereBelow(held.view, next, selected);
  }
  setHeld({ key: searchKey, view: next });
  return next;
}

function countText(count: number): string {
  if (count === 0) return "No results";
  return count === 1 ? "1 result" : `${count} results`;
}

/** "3 results", once the list has settled; empty while not searching. */
export function useSaidCount(count: number, searching: boolean): string {
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (!searching) {
      setSaid("");
      return;
    }
    const t = setTimeout(() => setSaid(countText(count)), ANNOUNCE_MS);
    return () => clearTimeout(t);
  }, [count, searching]);
  return said;
}

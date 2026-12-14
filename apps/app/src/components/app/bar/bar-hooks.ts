// The bar's small behaviours (SN-3): holding the number key, rows that stay put under the
// highlight, and the result count said to screen readers.

import type { SearchAllRow } from "@contracts/search";
import { useEffect, useState } from "react";

import { keepAboveHighlight, rowKey } from "./find/find-view";

/** Holding the number key this long shows the numbers (#find-hold). */
export const HOLD_MS = 350;
/** The result count is said once the list has settled this long. */
const ANNOUNCE_MS = 500;

/**
 * Holding `key` (⌘, Ctrl, or ⌥ in the browser) for 350 ms shows the numbers; letting go,
 * pressing anything else first, leaving the window or switching away hides them.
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
    const down = (e: KeyboardEvent) => {
      if (e.key !== key) {
        clearTimeout(timer);
        return;
      }
      if (!e.repeat && timer === undefined) timer = setTimeout(() => setHolding(true), HOLD_MS);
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
  const firstKey = rows[0] ? rowKey(rows[0]) : null;
  const [seenFirst, setSeenFirst] = useState<string | null>(null);
  if (firstKey !== seenFirst) {
    setSeenFirst(firstKey);
    if (firstKey) setSelected(firstKey);
  }
  return rows;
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

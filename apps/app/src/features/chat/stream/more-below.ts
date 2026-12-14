// The stream's bottom fade shows only while messages wait below what's in
// view (global.css `.chat-stream[data-more-below]`): at the newest message the
// last line stays crisp by the composer. Set straight on the node, so
// scrolling never redraws the rows.

import { type RefObject, useCallback, useEffect, useLayoutEffect } from "react";

import { hasMoreBelow } from "@/components/ui/menu-scroll";

/**
 * Keeps `data-more-below` right on the stream's scroller after each render
 * (rows arrive, the window moves) and when its box resizes (the composer
 * grows). Returns the update, for the stream's own scroll handler.
 */
export function useStreamMoreBelow(
  scrollRef: RefObject<HTMLElement | null>,
  /** Newer messages exist past the loaded window. */
  hasNewer: () => boolean,
  /** The scroller is mounted (a skeleton stands in until the first page). */
  scrollerShown: boolean,
): () => void {
  const sync = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (hasMoreBelow(el) || hasNewer()) el.setAttribute("data-more-below", "");
    else el.removeAttribute("data-more-below");
  }, [scrollRef, hasNewer]);
  useLayoutEffect(sync);
  useEffect(() => {
    const el = scrollRef.current;
    if (!scrollerShown || !el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRef, scrollerShown, sync]);
  return sync;
}

// The stream keeps its end while you're at the newest message (chat final):
// - its width changes: the right panel now widens in place for a reply chain
//   (call 7) instead of remounting the panels, so the lines rewrap;
// - the "New" pill leaves as you send (call 3), from the chain's box too,
//   where nothing else brings the stream to its end.

import { type RefObject, useEffect, useLayoutEffect } from "react";

export function useStayAtEnd(
  scrollRef: RefObject<HTMLElement | null>,
  atEndRef: RefObject<boolean>,
  toEnd: () => void,
  /** Set by a build that removed a row under a reader at the end (the "New" pill on send). */
  pinEnd: RefObject<boolean>,
): void {
  useLayoutEffect(() => {
    if (!pinEnd.current) return;
    pinEnd.current = false;
    toEnd();
    // Again once the rows below have been measured.
    requestAnimationFrame(toEnd);
  });
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      if (atEndRef.current) requestAnimationFrame(toEnd);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRef, atEndRef, toEnd]);
}

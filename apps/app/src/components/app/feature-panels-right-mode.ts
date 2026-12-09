// A wider right panel while something in it needs the room (FeaturePanelsShell's
// `rightMode`; Chat's reply chain, chat final call 7). The panel resizes in
// place through the library's imperative handle, so the group never remounts
// (the centre keeps its scroll); the width you drag in a mode is kept per
// feature and mode, and the panel goes back to its usual width after.

import { useLayoutEffect, useMemo, useRef } from "react";
import type { PanelImperativeHandle } from "react-resizable-panels";

/** A layout change this soon after the hook's own resize is that resize, not a drag. */
const OWN_RESIZE_MS = 300;

/** Where a mode's dragged width is kept (px). */
export function modeWidthKey(prefix: string, key: string): string {
  return `${prefix}:right:${key}`;
}

export function readModeWidth(storageKey: string): number | null {
  if (typeof window === "undefined") return null;
  try {
    const n = Number(window.localStorage.getItem(storageKey));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeModeWidth(storageKey: string, px: number): void {
  try {
    window.localStorage.setItem(storageKey, String(Math.round(px)));
  } catch {
    /* quota or storage disabled: non-fatal */
  }
}

export function useRightMode(
  prefix: string,
  mode: { key: string; size: string } | null,
  shown: boolean,
) {
  const panelRef = useRef<PanelImperativeHandle | null>(null);
  const active = useRef<string | null>(null);
  const usual = useRef<number | null>(null);
  /** When this hook last resized the panel: that change isn't a width you dragged. */
  const ownAt = useRef(0);
  const key = shown ? (mode?.key ?? null) : null;
  const size = mode?.size ?? null;

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const was = active.current;
    if (was === key) return;
    active.current = key;
    if (!panel) return;
    ownAt.current = Date.now();
    if (key) {
      // Into a mode: note the usual width, then the mode's (yours, or its default).
      if (!was) usual.current = panel.getSize().inPixels;
      panel.resize(readModeWidth(modeWidthKey(prefix, key)) ?? size ?? "420px");
    } else if (usual.current !== null) {
      panel.resize(usual.current);
      usual.current = null;
    }
  }, [key, size, prefix]);

  return useMemo(
    () => ({
      panelRef,
      inMode: () => active.current !== null,
      /** The width you dragged in the mode, kept for next time. */
      remember: () => {
        const panel = panelRef.current;
        if (Date.now() - ownAt.current < OWN_RESIZE_MS) return;
        if (panel && active.current) {
          writeModeWidth(modeWidthKey(prefix, active.current), panel.getSize().inPixels);
        }
      },
    }),
    [prefix],
  );
}

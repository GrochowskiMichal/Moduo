// The app's bottom bar, as far as toasts care (dock and island DI19 a).
//
// Whether it's on screen: toasts sit just above its centre; on a page without
// it (the join page, connecting an app, sign-in) they drop to the window's
// edge instead of floating over an empty band (Maciej's call 13 b,
// 2026-12-07).
//
// Whether one of its surfaces is open (More ▾, a Live capsule's card): those
// open upward into the toasts' spot, so while one is open toasts step under
// popovers (still over dialogs) and the thing you opened stays readable
// (call 14, 2026-12-07).
//
// The shell mounts and unmounts several times during boot and on a workspace
// switch, so each is a count of mounted marks, not a flag one unmount clears.

import { useEffect, useSyncExternalStore } from "react";

let bars = 0;
let surfaces = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function barShown(): boolean {
  return bars > 0;
}

function surfaceOpen(): boolean {
  return surfaces > 0;
}

/** Mark the bottom bar as on screen while the calling component is mounted. */
export function useMarkBottomBar(): void {
  useEffect(() => {
    bars += 1;
    if (bars === 1) emit();
    return () => {
      bars -= 1;
      if (bars === 0) emit();
    };
  }, []);
}

/** Mark one of the bar's upward surfaces (More ▾, a Live card) as open while `open`. */
export function useMarkBottomBarSurface(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    surfaces += 1;
    if (surfaces === 1) emit();
    return () => {
      surfaces -= 1;
      if (surfaces === 0) emit();
    };
  }, [open]);
}

/** True while a bottom bar is on screen. */
export function useBottomBarPresent(): boolean {
  return useSyncExternalStore(subscribe, barShown, barShown);
}

/** True while one of the bar's upward surfaces is open. */
export function useBottomBarSurfaceOpen(): boolean {
  return useSyncExternalStore(subscribe, surfaceOpen, surfaceOpen);
}

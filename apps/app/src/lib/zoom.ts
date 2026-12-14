// Desktop zoom (specs/themes.md §Zoom, TH-6, AC10). ⌘+ and ⌘− step through
// ZOOM_STEPS, ⌘0 goes back to 100%, and the level is remembered on this device
// (localStorage `moduo.zoom`, never synced) and restored at launch. The desktop
// app zooms its webview (`setZoom`, WKWebView's page zoom); a browser keeps its
// own zoom, so on the web every call here is a no-op and no key is bound.
//
// Not CSS `zoom` on the root: it breaks measurement in virtual lists and popovers.
//
// The store is module-level with a stable snapshot (a percent number), so every
// `useZoom()` caller (TH-5's Settings row) sees the same value.

import { useSyncExternalStore } from "react";

import { isTauriRuntime } from "./runtime";

/** The zoom levels, in percent. ⌘+ and ⌘− move one step; the ends stop. */
export const ZOOM_STEPS = [67, 75, 80, 90, 100, 110, 125, 150, 175, 200] as const;

export type ZoomPercent = (typeof ZOOM_STEPS)[number];

export const DEFAULT_ZOOM: ZoomPercent = 100;

/** Per device, never synced (AC8). A cache reset clears it like the other `moduo.*` keys. */
export const ZOOM_STORAGE_KEY = "moduo.zoom";

const MIN_ZOOM = ZOOM_STEPS[0];
const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

// ─── Pure step logic ────────────────────────────────────────────────────────

/** A stored value back to a step: a step's percent, else 100 (bad, missing or retired values). */
export function parseZoom(raw: unknown): ZoomPercent {
  const value = typeof raw === "string" ? Number(raw.trim()) : raw;
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_ZOOM;
  return (ZOOM_STEPS as readonly number[]).includes(value) ? (value as ZoomPercent) : DEFAULT_ZOOM;
}

/** One step up (+1) or down (−1); the same level at the ends. */
export function stepZoom(level: ZoomPercent, direction: 1 | -1): ZoomPercent {
  const index = ZOOM_STEPS.indexOf(level);
  const from = index === -1 ? ZOOM_STEPS.indexOf(DEFAULT_ZOOM) : index;
  const next = Math.min(Math.max(from + direction, 0), ZOOM_STEPS.length - 1);
  return ZOOM_STEPS[next] as ZoomPercent;
}

// ─── The store ──────────────────────────────────────────────────────────────

/** Applies a level to the webview: a scale factor (1.25 for 125%). */
export type ZoomApplier = (scale: number) => Promise<void>;

type ZoomStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

async function applyToWebview(scale: number): Promise<void> {
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  await getCurrentWebview().setZoom(scale);
}

function safeLocalStorage(): ZoomStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

let level: ZoomPercent = DEFAULT_ZOOM;
/** The last level the webview took; a refused apply falls back to it. */
let confirmed: ZoomPercent = DEFAULT_ZOOM;
let loaded = false;
let enabled: () => boolean = isTauriRuntime;
let applier: ZoomApplier = applyToWebview;
let storage: () => ZoomStorage | null = safeLocalStorage;
/** Applies run one after another, so quick presses land in order. */
let queue: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

function readStored(): ZoomPercent {
  try {
    return parseZoom(storage()?.getItem(ZOOM_STORAGE_KEY));
  } catch {
    return DEFAULT_ZOOM;
  }
}

function writeStored(value: ZoomPercent): void {
  try {
    const store = storage();
    if (!store) return;
    if (value === DEFAULT_ZOOM) store.removeItem(ZOOM_STORAGE_KEY);
    else store.setItem(ZOOM_STORAGE_KEY, String(value));
  } catch {
    /* storage full or disabled: the level still applies for this session */
  }
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  level = readStored();
  // The webview starts at 100%: the stored level counts only once it took it.
  confirmed = DEFAULT_ZOOM;
}

function notify(): void {
  for (const listener of listeners) listener();
}

/**
 * Ask the webview for `value`. A refusal (a shell without the zoom permission)
 * rolls the shown level back to what the webview has. A key press also puts the
 * stored level back; a refused launch keeps it, for a shell that can zoom.
 */
function apply(value: ZoomPercent, { atLaunch = false } = {}): Promise<void> {
  queue = queue.then(async () => {
    try {
      await applier(value / 100);
      confirmed = value;
    } catch (err) {
      console.error("[zoom] the webview refused the zoom level:", err);
      // Only roll back if nothing newer has been asked for since.
      if (level === value && level !== confirmed) {
        level = confirmed;
        if (!atLaunch) writeStored(level);
        notify();
      }
    }
  });
  return queue;
}

function set(value: ZoomPercent): Promise<void> {
  if (!enabled()) return Promise.resolve();
  ensureLoaded();
  if (value === level) return Promise.resolve();
  level = value;
  writeStored(level);
  notify();
  return apply(level);
}

/** Whether this app zooms itself (the desktop app). False in a browser. */
export function isZoomSupported(): boolean {
  return enabled();
}

/** The current level in percent (100 in a browser). */
export function getZoom(): ZoomPercent {
  if (!enabled()) return DEFAULT_ZOOM;
  ensureLoaded();
  return level;
}

/** ⌘+: one step up; nothing at 200%. */
export function zoomIn(): Promise<void> {
  return set(stepZoom(getZoom(), 1));
}

/** ⌘−: one step down; nothing at 67%. */
export function zoomOut(): Promise<void> {
  return set(stepZoom(getZoom(), -1));
}

/** ⌘0: back to 100%. */
export function resetZoom(): Promise<void> {
  return set(DEFAULT_ZOOM);
}

export function canZoomIn(value: ZoomPercent = getZoom()): boolean {
  return value < MAX_ZOOM;
}

export function canZoomOut(value: ZoomPercent = getZoom()): boolean {
  return value > MIN_ZOOM;
}

/** Called when the level changes. Returns the unsubscribe. */
export function subscribeZoom(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Launch (show-window.ts, before the window shows): apply the stored level.
 * Always applies, 100% included: a reload of the page (a cache reset, a UI
 * bundle applied) keeps the webview's own zoom while storage may say otherwise.
 */
export function startZoom(): Promise<void> {
  if (!enabled()) return Promise.resolve();
  ensureLoaded();
  return apply(level, { atLaunch: true });
}

export interface UseZoom {
  /** The level in percent, one of ZOOM_STEPS. */
  percent: ZoomPercent;
  /** False in a browser: hide the Zoom row there. */
  supported: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  zoomIn: () => Promise<void>;
  zoomOut: () => Promise<void>;
  reset: () => Promise<void>;
}

/** The zoom level, live, with its actions (TH-5's Settings → Appearance → Zoom row). */
export function useZoom(): UseZoom {
  const percent = useSyncExternalStore(subscribeZoom, getZoom, getZoom);
  return {
    percent,
    supported: isZoomSupported(),
    canZoomIn: canZoomIn(percent),
    canZoomOut: canZoomOut(percent),
    zoomIn,
    zoomOut,
    reset: resetZoom,
  };
}

/** Test-only: swap the platform check, the webview call and the storage; forget the state. */
export function resetZoomForTest(
  options: {
    enabled?: () => boolean;
    apply?: ZoomApplier;
    storage?: () => ZoomStorage | null;
  } = {},
): void {
  enabled = options.enabled ?? isTauriRuntime;
  applier = options.apply ?? applyToWebview;
  storage = options.storage ?? safeLocalStorage;
  level = DEFAULT_ZOOM;
  confirmed = DEFAULT_ZOOM;
  loaded = false;
  queue = Promise.resolve();
  listeners.clear();
}

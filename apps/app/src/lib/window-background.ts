// The desktop window's background follows the surface (specs/themes.md, TH-6,
// AC12 desktop). tauri.conf.json starts the window on Dark's canvas; before
// the window shows (show-window.ts) the app sets it to the stored canvas, so a
// Light or Black launch never flashes Dark, and an area the page hasn't drawn
// yet (a resize) shows the canvas, not another surface.
//
// The canvas comes from the `theme-color` meta, which applyAppearance keeps on
// the effective surface's canvas (pre-paint, a pick, Match system flipping).

import { isTauriRuntime } from "./runtime";

const META_SELECTOR = 'meta[name="theme-color"]';

/** `#rrggbb` only: the meta is ours, but the webview is not trusted with anything else. */
export function readCanvasHex(doc: Document = document): string | null {
  const content = doc.querySelector<HTMLMetaElement>(META_SELECTOR)?.content.trim() ?? "";
  return /^#[0-9a-f]{6}$/i.test(content) ? content.toLowerCase() : null;
}

async function setNativeBackground(hex: string): Promise<void> {
  const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  // The window and its webview: both paint before the page does.
  await getCurrentWebviewWindow().setBackgroundColor(hex);
}

/** Sets the window and webview colour; swapped in tests. */
let setBackground: (hex: string) => Promise<void> = setNativeBackground;
let enabled: () => boolean = isTauriRuntime;
let observers: MutationObserver[] = [];

/** The colour the window was last set to. */
let applied: string | null = null;
/** The newest canvas asked for. A drag through surfaces asks many times a second. */
let wanted: string | null = null;
/** True while the set loop runs; `settled` resolves when the latest loop ends. */
let active = false;
let settled: Promise<void> = Promise.resolve();

/**
 * Latest wins (themes call 31): one set at a time, and when it lands the loop
 * goes straight to the newest canvas, skipping every colour in between. The
 * first set starts at once, so a launch still paints before the window shows.
 */
async function drain(): Promise<void> {
  active = true;
  try {
    while (wanted !== null && wanted !== applied) {
      const hex = wanted;
      try {
        await setBackground(hex);
        applied = hex;
      } catch (err) {
        // A shell without the permission keeps tauri.conf.json's colour; nothing
        // else breaks. A newer canvas still gets its try; the same one waits for
        // the next change.
        console.error("[window-background] could not set the window colour:", err);
        if (wanted === hex) return;
      }
    }
  } finally {
    // Cleared in the same tick the loop ends, so a change can't slip in between.
    active = false;
  }
}

function sync(): Promise<void> {
  const hex = readCanvasHex();
  if (hex) wanted = hex;
  // A running loop picks the new colour up when its set lands.
  if (!active && wanted !== null && wanted !== applied) settled = drain();
  return settled;
}

/** Watch the meta's `content`, and `<head>` (not its subtree) for the meta arriving. */
function follow(): void {
  let watched: Element | null = null;
  const onContent = new MutationObserver(() => void sync());
  const watchMeta = () => {
    const meta = document.head.querySelector(META_SELECTOR);
    if (!meta || meta === watched) return;
    watched = meta;
    onContent.observe(meta, { attributes: true, attributeFilter: ["content"] });
  };
  const onHead = new MutationObserver(() => {
    watchMeta();
    void sync();
  });
  onHead.observe(document.head, { childList: true });
  observers = [onContent, onHead];
  watchMeta();
}

/**
 * Desktop only. Set the window colour to the current canvas and keep it there
 * when the surface changes. Never throws; resolves once the window has the
 * newest canvas asked for (the first set, or the latest if it changed meanwhile).
 */
export function startWindowBackground(): Promise<void> {
  if (!enabled() || typeof document === "undefined") return Promise.resolve();
  if (observers.length === 0 && typeof MutationObserver !== "undefined") follow();
  return sync();
}

/** Test-only: swap the platform check and the native call; stop following; forget the state. */
export function resetWindowBackgroundForTest(
  options: { enabled?: () => boolean; set?: (hex: string) => Promise<void> } = {},
): void {
  for (const observer of observers) observer.disconnect();
  observers = [];
  enabled = options.enabled ?? isTauriRuntime;
  setBackground = options.set ?? setNativeBackground;
  applied = null;
  wanted = null;
  active = false;
  settled = Promise.resolve();
}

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

let following = false;
let lastSet: string | null = null;

async function sync(): Promise<void> {
  const hex = readCanvasHex();
  if (!hex || hex === lastSet) return;
  lastSet = hex;
  try {
    await setNativeBackground(hex);
  } catch (err) {
    // A shell without the permission keeps tauri.conf.json's colour; nothing else breaks.
    lastSet = null;
    console.error("[window-background] could not set the window colour:", err);
  }
}

/**
 * Desktop only. Set the window colour to the current canvas and keep it there
 * when the surface changes. Never throws; resolves once the first set settles.
 */
export function startWindowBackground(): Promise<void> {
  if (!isTauriRuntime() || typeof document === "undefined") return Promise.resolve();
  if (!following && typeof MutationObserver !== "undefined") {
    following = true;
    // applyAppearance may add the meta or change its content.
    new MutationObserver(() => void sync()).observe(document.head, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["content"],
    });
  }
  return sync();
}

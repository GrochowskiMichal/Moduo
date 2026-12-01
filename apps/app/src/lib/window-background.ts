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
/** The colour last asked for; a quick second flip queues behind the first. */
let lastSet: string | null = null;
/** Sets run one after another, so the last flip is the colour that stays. */
let queue: Promise<void> = Promise.resolve();

function sync(): Promise<void> {
  const hex = readCanvasHex();
  if (!hex || hex === lastSet) return queue;
  lastSet = hex;
  queue = queue.then(async () => {
    try {
      await setNativeBackground(hex);
    } catch (err) {
      // A shell without the permission keeps tauri.conf.json's colour; nothing else breaks.
      if (lastSet === hex) lastSet = null;
      console.error("[window-background] could not set the window colour:", err);
    }
  });
  return queue;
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
  new MutationObserver(() => {
    watchMeta();
    void sync();
  }).observe(document.head, { childList: true });
  watchMeta();
}

/**
 * Desktop only. Set the window colour to the current canvas and keep it there
 * when the surface changes. Never throws; resolves once the first set settles.
 */
export function startWindowBackground(): Promise<void> {
  if (!isTauriRuntime() || typeof document === "undefined") return Promise.resolve();
  if (!following && typeof MutationObserver !== "undefined") {
    following = true;
    follow();
  }
  return sync();
}

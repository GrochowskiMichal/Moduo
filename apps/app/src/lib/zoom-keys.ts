// ⌘+ ⌘− ⌘0 (registry: zoom-in, zoom-out, zoom-reset), desktop only (TH-6). Mounted
// from main.tsx, outside the router, so the keys work signed out too. In a browser
// nothing is bound and the browser's own zoom gets the keys.

import { useAppHotkeys } from "./hotkeys";
import { isZoomSupported, resetZoom, zoomIn, zoomOut } from "./zoom";

export function useZoomKeys(): void {
  useAppHotkeys(
    {
      // At the ends the level stays put, but the key is still claimed: the webview
      // has no zoom of its own to fall back to.
      "zoom-in": () => void zoomIn(),
      "zoom-out": () => void zoomOut(),
      "zoom-reset": () => void resetZoom(),
    },
    { enabled: isZoomSupported() },
  );
}

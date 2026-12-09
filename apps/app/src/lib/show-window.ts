// Desktop-only: the main window starts hidden (tauri.conf.json `visible: false`)
// so the webview never shows a blank frame before React paints. Show it from an
// effect, which runs after React's first commit. Not requestAnimationFrame: a
// hidden WKWebView window doesn't tick frames. Rust shows the window anyway
// after ~2 s (src-tauri/src/lib.rs `WINDOW_SHOW_FALLBACK`) if this never runs.

import { useEffect } from "react";

import { isTauriRuntime } from "./runtime";
import { startWindowBackground } from "./window-background";
import { startZoom } from "./zoom";

export function useShowWindowAfterFirstCommit(): void {
  useEffect(() => {
    if (!isTauriRuntime()) return;
    // Before the window shows, and after a bundle reload too (TH-6): the window colour
    // takes the stored canvas (no Dark flash on Light or Black) and the webview the
    // stored zoom. allSettled: a refusal must never keep the window hidden.
    const ready = Promise.allSettled([startWindowBackground(), startZoom()]);
    // A reload the shell made for a UI bundle (SF-5) keeps the window as it was: an apply while
    // it is hidden (closed to the Dock or menu bar, minimised) must not bring it back.
    if (takeBundleReloadMark()) return;
    void (async () => {
      await ready;
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        await getCurrentWindow().show();
      } catch (err) {
        console.error("[show-window] failed to show the main window:", err);
      }
    })();
  }, []);
}

const BUNDLE_RELOAD_MARK = "moduo:bundle-reload";

/** True once after a shell-made bundle reload (apps/desktop/src-tauri/src/bundle/host.rs). */
export function takeBundleReloadMark(
  storage: Pick<Storage, "getItem" | "removeItem"> | null = safeSession(),
): boolean {
  try {
    if (storage?.getItem(BUNDLE_RELOAD_MARK) !== "1") return false;
    storage.removeItem(BUNDLE_RELOAD_MARK);
    return true;
  } catch {
    return false;
  }
}

function safeSession(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

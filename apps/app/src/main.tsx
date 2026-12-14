import "./lib/auth-url-boot";
import { RouterProvider } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import ReactDOM from "react-dom/client";

import { RootErrorBoundary } from "./components/app/root-error-boundary";
import { Toaster } from "./components/ui/sonner";
import { TooltipProvider } from "./components/ui/tooltip";
import { onMailV4, readMailV4 } from "./features/email/v4/flag";
import { APP_BUILD, IS_DESKTOP } from "./features/settings/about";
import { startAppearance } from "./lib/appearance";
import { installChunkReload } from "./lib/chunk-reload";
import { useConfirmBeforeQuit } from "./lib/confirm-before-quit";
import { applyKeyPreset } from "./lib/hotkeys/preset";
import { useKeepInMenuBar } from "./lib/keep-in-menu-bar";
import { startNewVersionCheck } from "./lib/new-version-check";
import { applyMotion, readLocalPreferences, usePreferences } from "./lib/preferences";
import { useShowWindowAfterFirstCommit } from "./lib/show-window";
import { useZoomKeys } from "./lib/zoom-keys";
import { router } from "./router";
import "./global.css";

// Pre-paint: synchronously apply the cached appearance + motion override to <html>
// before React mounts. Prevents a flash of default theme / full motion on launch.
// startAppearance also follows the system (Match system, contrast "system").
// The cloud-synced values are reconciled later inside useAppearance/usePreferences.
startAppearance();
applyMotion(readLocalPreferences().motion);

// A chunk the host no longer serves (a tab older than the last 3 deploys) reloads once.
installChunkReload();

// Web only (REL-4): a tab left open across a release offers "Moduo was updated ·
// Reload", and never reloads by itself.
if (!IS_DESKTOP && APP_BUILD !== "dev") startNewVersionCheck({ bundledBuild: APP_BUILD });

window.addEventListener("error", (event) => {
  console.error("Global error event:", event.error ?? event.message);
});

window.addEventListener("unhandledrejection", (event) => {
  console.error("Unhandled promise rejection:", event.reason);
});

// Mount the preferences domain app-wide so it reconciles with the cloud on every
// launch / sign-in (mirrors how appearance rides the always-mounted Toaster). The
// hook no-ops until signed in, and the boot landing/motion still first-paint from
// the localStorage mirror — this keeps the mirror in sync for the next launch.
function PreferencesSync() {
  const { preferences } = usePreferences({ syncOwner: true });
  // The keyboard preset, for every module (MV4-12b). Only with Mail v4 on: the choice
  // follows the person, and a computer without the flag keeps today's keys (AC72).
  const preset = useSyncExternalStore(onMailV4, readMailV4) ? preferences.keyPreset : "moduo";
  useEffect(() => applyKeyPreset(preset), [preset]);
  return null;
}

// Desktop-only: mirror the confirm-before-quit pref into Rust so the native quit
// handlers (⌘Q menu item + window CloseRequested) can read it. No-op on web. DF-19f-quit.
function ConfirmBeforeQuit() {
  useConfirmBeforeQuit();
  // TV-D12: and whether closing the window keeps Moduo in the menu bar.
  useKeepInMenuBar();
  return null;
}

// Desktop-only: reveal the window, created hidden, once React has committed (with
// the stored window colour and zoom set first), and bind ⌘+ ⌘− ⌘0 (TH-6).
function ShowWindow() {
  useShowWindowAfterFirstCommit();
  useZoomKeys();
  return null;
}

// The TanStack Devtools panel, in development builds only: production never
// reaches the import, so the bundler drops it (scripts/check-bundle-size.ts guards the size).
// Not under automation (Playwright sets navigator.webdriver; its trigger used to
// sit over toast buttons), and off with MODUO_DEVTOOLS=0.
const TanStackDevtoolsPanel =
  process.env.NODE_ENV === "development" &&
  import.meta.env.MODUO_DEVTOOLS !== "0" &&
  !(typeof navigator !== "undefined" && navigator.webdriver)
    ? lazy(() => import("./lib/devtools/tanstack-devtools"))
    : null;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <RootErrorBoundary>
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>
    <Toaster />
    <PreferencesSync />
    <ConfirmBeforeQuit />
    <ShowWindow />
    {TanStackDevtoolsPanel ? (
      <Suspense fallback={null}>
        <TanStackDevtoolsPanel />
      </Suspense>
    ) : null}
  </RootErrorBoundary>,
);

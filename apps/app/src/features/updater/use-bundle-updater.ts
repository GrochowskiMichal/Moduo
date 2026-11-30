// OTA UI bundles in the desktop app (SF-5, specs/ship-fast.md B, AC7, AC10, AC12). 8 s after
// launch and every 60 minutes the page asks the shell to check (`bundle_check`); the shell
// downloads, verifies and installs a newer bundle, and this offers it with the ready toast. It
// applies (`bundle_apply`, which reloads the page) on Reload or when the window is hidden, never
// while a reload hold is set (`bundle-holds.ts`). At launch the shell applies a pending bundle
// itself (apps/desktop/src-tauri/src/bundle/startup.rs).

import { IS_DESKTOP } from "../settings/about";
import { activeBundleHolds, subscribeBundleHolds } from "./bundle-holds";
import { showBundleReadyToast } from "./update-toast";
import { requestNativeUpdateCheck } from "./use-updater";

export const BUNDLE_CHECK_DELAY_MS = 8_000;
export const BUNDLE_CHECK_INTERVAL_MS = 3_600_000;

/** `bundle_check`'s answer (`BundleCheckResult` in the shell's `bundle/host.rs`). */
export type BundleCheckResult =
  | { status: "none" }
  | { status: "ready"; build: number; version: string }
  | { status: "clear" }
  | { status: "native_update_required"; minNativeApi: number }
  | { status: "error"; message: string };

export type ReadyBundle = { build: number; version: string };

/** The part of `document` the updater watches. */
export type VisibilityDocument = {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
};

export type BundleUpdaterDeps = {
  invoke: (cmd: string, args?: unknown) => Promise<unknown>;
  /** A new build is ready: offer it once per build; `reload` applies it (after any hold). */
  onReady: (bundle: ReadyBundle, reload: () => void) => void;
  /** A newer bundle needs a newer app: the native updater offers the app update. */
  onNativeUpdateRequired: () => void;
  document: VisibilityDocument;
};

/** Start checking and applying; returns `stop`. */
export function startBundleUpdater(deps: BundleUpdaterDeps): () => void {
  const { invoke, document } = deps;
  const offered = new Set<number>();
  let stopped = false;
  // A ready build or a revoked one waits for an apply moment.
  let pending = false;
  // Reload was pressed; it applies once the last hold clears.
  let reloadRequested = false;
  let applying = false;
  let interval: ReturnType<typeof setInterval> | undefined;

  const hidden = () => document.visibilityState === "hidden";

  const apply = async () => {
    if (stopped || !pending || applying || activeBundleHolds().length > 0) return;
    applying = true;
    pending = false;
    reloadRequested = false;
    try {
      const result = (await invoke("bundle_apply")) as { applied?: boolean } | null;
      // The shell didn't switch (its state moved, or a save failed): still pending.
      if (!result?.applied) pending = true;
    } catch {
      pending = true;
    } finally {
      applying = false;
    }
  };

  const reload = () => {
    reloadRequested = true;
    void apply();
  };

  const settle = (result: BundleCheckResult) => {
    if (result.status === "native_update_required") deps.onNativeUpdateRequired();
    if (result.status !== "ready" && result.status !== "clear") return;
    pending = true;
    // A revoked build is usually a broken one: leave it now, or as soon as no hold is set.
    if (result.status === "clear") {
      reloadRequested = true;
      void apply();
      return;
    }
    if (result.status === "ready" && !offered.has(result.build)) {
      offered.add(result.build);
      deps.onReady({ build: result.build, version: result.version }, reload);
    }
    // Already hidden (closed to the Dock): this is the moment.
    if (hidden()) void apply();
  };

  const check = async () => {
    let result: BundleCheckResult | null = null;
    try {
      result = (await invoke("bundle_check")) as BundleCheckResult | null;
    } catch {
      // Offline or the shell refused: quiet; the next interval tries again.
    }
    if (!stopped && result) settle(result);
  };

  const onVisibility = () => {
    if (hidden()) void apply();
  };
  // A Reload pressed while held, or a window still hidden, applies once the last hold clears.
  // A hide that came and went while held doesn't: the window is back in use.
  const onHolds = () => {
    if (activeBundleHolds().length === 0 && (reloadRequested || hidden())) void apply();
  };

  const first = setTimeout(() => {
    void check();
    interval = setInterval(() => void check(), BUNDLE_CHECK_INTERVAL_MS);
  }, BUNDLE_CHECK_DELAY_MS);
  document.addEventListener("visibilitychange", onVisibility);
  const unsubscribe = subscribeBundleHolds(onHolds);

  return () => {
    stopped = true;
    clearTimeout(first);
    if (interval !== undefined) clearInterval(interval);
    document.removeEventListener("visibilitychange", onVisibility);
    unsubscribe();
  };
}

async function tauriInvoke(cmd: string, args?: unknown): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args as Record<string, unknown> | undefined);
}

/**
 * Desktop builds only: runs the bundle updater with the real shell and returns its stop. The
 * router's root layout starts it lazily, signed in or not, so a signed-out app updates too.
 */
export function startDesktopBundleUpdater(): () => void {
  if (!IS_DESKTOP || import.meta.env.MODUO_TARGET === "web") return () => {};
  return startBundleUpdater({
    invoke: tauriInvoke,
    onReady: ({ version }, reload) => showBundleReadyToast(version, reload),
    onNativeUpdateRequired: requestNativeUpdateCheck,
    document,
  });
}

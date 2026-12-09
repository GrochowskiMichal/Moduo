/**
 * Tauri in-app updater hook.
 *
 * On mount (and optionally on demand), checks the endpoint configured in
 * tauri.conf.json `plugins.updater.endpoints`. When an update is available:
 *   - `update` holds the Update object (version, notes, pub_date)
 *   - call `downloadAndInstall()` to apply it (no restart yet)
 *   - call `relaunch()` to restart the app after install completes
 *
 * On web, all exported values are inert so the same component tree renders
 * without conditional branches at the call site.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { IS_DESKTOP } from "../settings/about";
import { setBundleHold } from "./bundle-holds";

// Tauri updater types — only imported on desktop; guarded by IS_DESKTOP below.
type TauriUpdate = {
  /** The installed app's (shell's) version, which this update replaces. */
  currentVersion?: string;
  version: string;
  body: string | null;
  date: string | null;
  download: (cb?: (progress: DownloadProgress) => void) => Promise<void>;
  install: () => Promise<void>;
};

type DownloadProgress = {
  event: "Started" | "Progress" | "Finished";
  data: {
    contentLength?: number;
    chunkLength?: number;
  };
};

export type UpdaterState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "up-to-date" }
  | { phase: "available"; update: TauriUpdate }
  | { phase: "downloading"; progressPct: number | null }
  | { phase: "ready" } // downloaded, waiting for relaunch
  | { phase: "error"; message: string };

// A UI bundle that needs a newer app (SF-5, AC10) asks the launch flow to check again, so its
// toast offers the app update.
const nativeCheckRequests = new Set<() => void>();

/** Ask `UpdateOnLaunch` to check for a native update now. */
export function requestNativeUpdateCheck(): void {
  for (const listener of nativeCheckRequests) listener();
}

export function onNativeUpdateCheckRequest(listener: () => void): () => void {
  nativeCheckRequests.add(listener);
  return () => {
    nativeCheckRequests.delete(listener);
  };
}

export function useUpdater(checkOnMount = true) {
  const [state, setState] = useState<UpdaterState>({ phase: "idle" });
  const checkedRef = useRef(false);

  const check = useCallback(async () => {
    if (!IS_DESKTOP) return;
    setState({ phase: "checking" });
    try {
      const { check: checkUpdate } = await import("@tauri-apps/plugin-updater");
      const update = await checkUpdate();
      if (update?.available) {
        setState({ phase: "available", update: update as unknown as TauriUpdate });
      } else {
        setState({ phase: "up-to-date" });
      }
    } catch (err) {
      setState({ phase: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  const downloadAndInstall = useCallback(async () => {
    if (state.phase !== "available") return;
    const { update } = state;
    setState({ phase: "downloading", progressPct: null });
    // No UI bundle reload from here on: the relaunch follows (SF-5, AC12). An error clears it.
    setBundleHold("native-update", true);
    try {
      let downloaded = 0;
      let total: number | null = null;
      await update.download((progress) => {
        if (progress.event === "Started") {
          total = progress.data.contentLength ?? null;
        }
        if (progress.event === "Progress") {
          downloaded += progress.data.chunkLength ?? 0;
          const pct = total ? Math.round((downloaded / total) * 100) : null;
          setState({ phase: "downloading", progressPct: pct });
        }
        if (progress.event === "Finished") {
          setState({ phase: "downloading", progressPct: 100 });
        }
      });
      await update.install();
      setState({ phase: "ready" });
    } catch (err) {
      setBundleHold("native-update", false);
      setState({ phase: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }, [state]);

  const relaunch = useCallback(async () => {
    if (!IS_DESKTOP) return;
    try {
      const { relaunch: tauriRelaunch } = await import("@tauri-apps/plugin-process");
      await tauriRelaunch();
    } catch {
      // Fallback: the app typically relaunches automatically after install
    }
  }, []);

  useEffect(() => {
    if (!checkOnMount || checkedRef.current) return;
    checkedRef.current = true;
    void check();
  }, [check, checkOnMount]);

  return { state, check, downloadAndInstall, relaunch };
}

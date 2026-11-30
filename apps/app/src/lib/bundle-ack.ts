// SF-3 health check: once this UI build mounts in the desktop shell, it tells the shell
// (`bundle_ack`). An OTA bundle that never acknowledges is reverted after 30 seconds.

import { useEffect } from "react";

import { isTauriRuntime } from "./runtime";

type Invoke = (cmd: string, args: { build: number }) => Promise<unknown>;

/** The bundle build baked in at build time; 0 when unset or not a positive integer. */
export function parseBundleBuild(raw?: string): number {
  const trimmed = raw?.trim() ?? "";
  return /^\d+$/.test(trimmed) ? Number(trimmed) : 0;
}

const BUNDLE_BUILD = parseBundleBuild(import.meta.env.MODUO_BUNDLE_BUILD as string | undefined);

async function tauriInvoke(cmd: string, args: { build: number }): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

/** True only when the shell accepted the ack; never throws. */
export async function ackBundle({
  build = BUNDLE_BUILD,
  isTauri = isTauriRuntime,
  invoke = tauriInvoke,
}: { build?: number; isTauri?: () => boolean; invoke?: Invoke } = {}): Promise<boolean> {
  if (build <= 0 || !isTauri()) return false;
  try {
    await invoke("bundle_ack", { build });
    return true;
  } catch {
    return false;
  }
}

/** Acknowledge this bundle once, on desktop. */
export function useBundleAck(): void {
  useEffect(() => {
    void ackBundle();
  }, []);
}

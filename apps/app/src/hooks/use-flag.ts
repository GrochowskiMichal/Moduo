/**
 * React's side of the feature flags (SF-7, lib/flags.ts).
 *
 *   const on = useFlag("my-flag");   // false until a value was fetched for this person
 *
 * `useFlagsSync` starts the store for the signed-in person and workspace; the app
 * shell mounts it once.
 */

import { useEffect, useSyncExternalStore } from "react";

import { APP_VERSION, DESKTOP_CHANNEL, IS_DESKTOP } from "../features/settings/about";
import {
  type FlagEnvironment,
  type FlagKey,
  flagOn,
  flagsVersion,
  startFlags,
  stopFlags,
  subscribeFlags,
} from "../lib/flags";

/** Where this app runs, as analytics names it (`environment` in docs/posthog.md). */
function currentEnvironment(): FlagEnvironment {
  if (DESKTOP_CHANNEL) return DESKTOP_CHANNEL;
  const host = typeof window === "undefined" ? "" : window.location.hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
  return local ? "development" : "preview";
}

/** Whether a flag is on for the signed-in person. Re-renders when it changes. */
export function useFlag(key: FlagKey): boolean {
  const version = useSyncExternalStore(subscribeFlags, flagsVersion, flagsVersion);
  return version >= 0 ? flagOn(key) : false;
}

/** Keeps the flag store on the signed-in person and workspace; everything off once signed out. */
export function useFlagsSync(userId: string | null, workspaceId: string | null): void {
  useEffect(() => {
    if (!userId) {
      stopFlags();
      return;
    }
    startFlags({
      userId,
      workspaceId,
      platform: IS_DESKTOP ? "desktop" : "web",
      environment: currentEnvironment(),
      build: APP_VERSION,
    });
  }, [userId, workspaceId]);

  // The shell unmounts on sign-out (AppGate) without a last render: stop there.
  useEffect(() => () => stopFlags(), []);
}

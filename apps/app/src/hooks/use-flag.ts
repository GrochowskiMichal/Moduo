/**
 * React's side of the feature flags (SF-7, lib/flags.ts).
 *
 *   const on = useFlag("my-flag");   // false until a value was fetched for this person
 *
 * `useFlagsSync` starts the store for the signed-in person and workspace; the app
 * shell mounts it once.
 */

import { useEffect, useSyncExternalStore } from "react";

import { APP_VERSION, IS_DESKTOP, resolveAppEnvironment } from "../features/settings/about";
import {
  type FlagKey,
  flagOn,
  type FlagsSnapshot,
  flagsSnapshot,
  flagsVersion,
  startFlags,
  stopFlags,
  subscribeFlags,
} from "../lib/flags";

/** Whether a flag is on for the signed-in person. Re-renders when it changes. */
export function useFlag(key: FlagKey): boolean {
  const version = useSyncExternalStore(subscribeFlags, flagsVersion, flagsVersion);
  return version >= 0 ? flagOn(key) : false;
}

/**
 * Every flag at once, for code that filters by flags (the module tabs): a new
 * object, with a new `on`, whenever a value changes, so a memo over `flags`
 * or `flags.on` recomputes (the React Compiler keys on `flags.on`). `ready`
 * says the store has started for this person.
 */
export function useFlags(): FlagsSnapshot {
  return useSyncExternalStore(subscribeFlags, flagsSnapshot, flagsSnapshot);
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
      environment: resolveAppEnvironment(),
      build: APP_VERSION,
    });
  }, [userId, workspaceId]);

  // The shell unmounts on sign-out (AppGate) without a last render: stop there.
  useEffect(() => () => stopFlags(), []);
}

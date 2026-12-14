/**
 * Hides unfinished UI behind a feature flag (SF-8, lib/flags.ts):
 *
 *   <FlagGate flag="my-flag">…the new thing…</FlagGate>
 *   <FlagGate flag="my-flag" fallback={<OldThing />}>…</FlagGate>
 *
 * Off (the fallback, or nothing) until a value was fetched for this person.
 * A whole module tab goes behind a flag with `flag` on its nav item
 * (app-chrome-constants.ts) instead, which also hides its ⌘N, capture type
 * and route.
 */

import type { ReactNode } from "react";

import { useFlag } from "../hooks/use-flag";
import type { FlagKey } from "../lib/flags";

export function FlagGate({
  flag,
  children,
  fallback = null,
}: {
  flag: FlagKey;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return useFlag(flag) ? children : fallback;
}

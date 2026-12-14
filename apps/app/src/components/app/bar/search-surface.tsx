// Which ⌘K and ⌘N the app runs (SN-3): the one bar with the search-and-new flag on, today's
// palette and the module's own New with it off. Quick capture (⌘⇧K) stays either way until
// SN-14 removes it.

import { lazy, Suspense } from "react";

import { useFlag } from "../../../hooks/use-flag";
import { useShortcut } from "../../../lib/shortcuts";
import type { ModuleNavItem } from "../app-chrome-types";
import { dispatchCreateNew } from "../create-events";
import { GlobalCommandPalette } from "../global-command-palette";
import { dispatchOpenBar } from "./bar-events";

// Its own chunk, fetched as soon as the flag is on (at boot), so the first screen doesn't
// carry it while the bar is in testing.
const SearchNewBar = lazy(() => import("./bar").then((m) => ({ default: m.SearchNewBar })));

/** ⌘N: the bar on New with the flag on; otherwise the module makes its item. */
export function useNewItemKey(): void {
  const bar = useFlag("search-and-new");
  useShortcut("new-item", () => (bar ? dispatchOpenBar({ verb: "new" }) : dispatchCreateNew()));
}

export function SearchSurface({ navItems }: { navItems: readonly ModuleNavItem[] }) {
  const bar = useFlag("search-and-new");
  if (!bar) return <GlobalCommandPalette />;
  return (
    <Suspense fallback={null}>
      <SearchNewBar navItems={navItems} />
    </Suspense>
  );
}

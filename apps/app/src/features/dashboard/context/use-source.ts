// The dashboard's one kind of read (DB-5): presence-gated, race-safe, kept
// for the session, read again on `moduo:data-refresh` and on re-focus. Split
// out of dashboard-data-context.tsx (HW-16) so source hooks can live in their
// own files.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { sessionResources, useResource } from "@/lib/resource-cache";
import { getRuntime } from "@/lib/runtime";
import type { ModuoRuntime } from "@/lib/runtime.types";
import { onLifecycle } from "@/lib/sync/conductor/lifecycle";

/** Any module mutation can dispatch this to refresh every live widget. */
export const DASHBOARD_DATA_REFRESH_EVENT = "moduo:data-refresh";

export function requestDashboardDataRefresh(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DASHBOARD_DATA_REFRESH_EVENT));
}

export interface WidgetSource<T> {
  data: T;
  loading: boolean;
  error: boolean;
  /**
   * When the last good value came (ms), for the kit's "Updated <time>" (HW-2,
   * AC13): with `error`, the value shown is stale. Null or absent when there is
   * no good value yet, so an error then is a first failure.
   */
  updatedAt?: number | null;
  /** Refetch now; resolves once the fresh data has been applied (awaitable). */
  reload: () => Promise<void>;
}

export function idleSource<T>(data: T): WidgetSource<T> {
  return { data, loading: false, error: false, reload: () => Promise.resolve() };
}

/**
 * One presence-gated, race-safe read, kept for the session: its last good value
 * lives in the session cache (`lib/resource-cache.ts`), so coming back to Home
 * draws it on the first render and the refresh runs behind it (`loading` is
 * true only while there's no value yet). When `enabled` is false it stays idle
 * (never fetches). Reads again on mount, on `moduo:data-refresh`, on tab
 * re-focus and when `refreshKey` changes; the latest read wins; a failed read
 * keeps the last good value (or `empty`) and sets `error`.
 */
export function useSource<T>(
  name: string,
  enabled: boolean,
  userId: string | null,
  workspaceId: string | null,
  empty: T,
  fetcher: (runtime: ModuoRuntime, workspaceId: string) => Promise<T>,
  /** Read again whenever this changes (a stamp of what the read depends on). */
  refreshKey: string | number = 0,
): WidgetSource<T> {
  const key =
    enabled && userId && workspaceId ? `dashboard:${name}:${userId}:${workspaceId}` : null;
  const snap = useResource<T>(key);
  const fetcherRef = useRef(fetcher);
  // The first `empty` stays: array sources pass a fresh `[]` per render, and a
  // new identity each render would redraw every reader.
  const [emptyValue] = useState(empty);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  const read = useCallback((): Promise<void> => {
    const runtime = getRuntime();
    if (!key || !workspaceId || !runtime) return Promise.resolve();
    return sessionResources.fetch(key, () => fetcherRef.current(runtime, workspaceId));
  }, [key, workspaceId]);

  // On mount and on a new stamp, always a fresh read (the latest wins): reusing
  // one still out from an earlier visit could miss an edit made since.
  useEffect(() => {
    void read();
  }, [read, refreshKey]);

  useEffect(() => {
    if (!key || typeof window === "undefined") return;
    const onRefresh = () => void read();
    // Shown again: read again (from the app's one lifecycle source, DP-2).
    const stopHearing = onLifecycle((event) => {
      if (event === "visible") void read();
    });
    window.addEventListener(DASHBOARD_DATA_REFRESH_EVENT, onRefresh);
    return () => {
      window.removeEventListener(DASHBOARD_DATA_REFRESH_EVENT, onRefresh);
      stopHearing();
    };
  }, [key, read]);

  const data = key && snap.data !== undefined ? snap.data : emptyValue;
  const loading = !!key && snap.loading;
  const error = !!key && snap.error;
  const updatedAt = key ? (snap.updatedAt ?? null) : null;
  return useMemo(
    () => ({ data, loading, error, updatedAt, reload: read }),
    [data, loading, error, updatedAt, read],
  );
}

// The dashboard's one read primitive (DB-5), split out of
// `dashboard-data-context.tsx` to keep that file under the size ratchet
// (HW-21): a presence-gated, race-safe, session-cached read, plus On my
// plate's chat source on top of it. The context re-exports what others import.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { sessionResources, useResource } from "@/lib/resource-cache";
import { getRuntime } from "@/lib/runtime";
import type { ModuoRuntime } from "@/lib/runtime.types";
import { onLifecycle } from "@/lib/sync/conductor/lifecycle";

import { EMPTY_PLATE_CHAT, type PlateChatData, readPlateChat } from "../plate-source";

/** Any module mutation can dispatch this to refresh every live widget. */
export const DASHBOARD_DATA_REFRESH_EVENT = "moduo:data-refresh";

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

/** How long a burst of Catch up row changes settles before a re-read (Catch up's own wait). */
const CATCHUP_SETTLE_MS = 400;

/**
 * A count that goes up once a burst of your Catch up rows in this workspace
 * settles (or a gap may have been missed), through the chat port's live feed.
 * Idle while `userId` is null or the runtime has no live rows.
 */
function useCatchupStamp(userId: string | null, workspaceId: string | null): number {
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    const listen = getRuntime()?.chat?.onCatchupChange;
    if (!userId || !listen || typeof window === "undefined") return;
    let timer: number | null = null;
    const stop = listen(userId, (ws) => {
      if (ws !== null && ws !== workspaceId) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        setStamp((n) => n + 1);
      }, CATCHUP_SETTLE_MS);
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      stop();
    };
  }, [userId, workspaceId]);
  return stamp;
}

/**
 * HW-21: On my plate's chat (your open Catch up items that ask something of
 * you): read on mount, when Home is back in front, and when your Catch up rows
 * move (an item answered in Chat leaves Home too). Only with an On my plate
 * tile and Chat to read.
 */
export function usePlateChatSource(
  wanted: boolean,
  chatVisible: boolean,
  userId: string | null,
  workspaceId: string | null,
): WidgetSource<PlateChatData> {
  const on = wanted && chatVisible;
  const stamp = useCatchupStamp(on ? userId : null, workspaceId);
  return useSource<PlateChatData>(
    "plate-chat",
    on,
    userId,
    workspaceId,
    EMPTY_PLATE_CHAT,
    readPlateChat,
    stamp,
  );
}

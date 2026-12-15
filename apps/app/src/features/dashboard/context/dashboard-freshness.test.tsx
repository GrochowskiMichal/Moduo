// AC13 for every Home source (HW-2, HW-10): a read that fails keeps the last
// good value with the time it came ("Updated 10:31"); a first failure has no
// time, so the tile shows the error state with a retry. Fetched sources carry
// the session cache's stamp (`useSource`); store-backed ones (tasks, queue,
// waiting) carry when the shared store was last in step with the server
// (`syncedAtFor`, through `storeSignals`).

import { beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

const fake = rs.hoisted(() => {
  const state = {
    fail: false,
    pending: [] as Array<{ resolve: (rows: unknown[]) => void; reject: (e: Error) => void }>,
  };
  const runtime = {
    notesV2: {
      recent() {
        return new Promise<unknown[]>((resolve, reject) => state.pending.push({ resolve, reject }));
      },
    },
  };
  return { state, runtime, auth: { userId: "u1" } };
});

rs.mock("@/lib/runtime", () => ({ getRuntime: () => fake.runtime }));
rs.mock("@/providers/auth-provider", () => ({ useAuth: () => fake.auth }));

import { sessionResources } from "@/lib/resource-cache";
import { forgetSyncedAt, syncedAtFor } from "@/lib/sync/synced-at";

import type { DashboardLayout } from "../engine/types";
import { tileStatus } from "../kit/source-gate";
import {
  DASHBOARD_DATA_REFRESH_EVENT,
  DashboardDataProvider,
  storeSignals,
  useDashboardSource,
  type WidgetSource,
} from "./dashboard-data-context";

const LAYOUT: DashboardLayout = {
  version: 2,
  pages: [
    {
      id: "home",
      widgets: [{ id: "n", type: "recent-notes", size: "2x2", x: 0, y: 0, config: {} }],
    },
  ],
};

let latest: WidgetSource<unknown[]> | null = null;
function NotesReader() {
  latest = useDashboardSource("recentNotes");
  return null;
}

beforeEach(() => {
  sessionResources.clear();
  fake.state.pending.length = 0;
  latest = null;
  cleanup();
});

describe("useSource passes the last good answer's time through (AC13)", () => {
  it("has no time before an answer, stamps a good one, keeps it through a failure", async () => {
    render(
      <DashboardDataProvider layout={LAYOUT} workspaceId="ws1">
        <NotesReader />
      </DashboardDataProvider>,
    );
    await act(async () => {});
    expect(latest?.updatedAt ?? null).toBeNull();

    const before = Date.now();
    await act(async () => {
      fake.state.pending[0]?.resolve([{ id: "a" }]);
    });
    const stamped = latest?.updatedAt ?? null;
    expect(stamped).not.toBeNull();
    expect(stamped as number).toBeGreaterThanOrEqual(before);
    expect(latest?.error).toBe(false);

    // The next read fails: the note stays, with the time it came.
    await act(async () => {
      window.dispatchEvent(new CustomEvent(DASHBOARD_DATA_REFRESH_EVENT));
    });
    await act(async () => {
      fake.state.pending.at(-1)?.reject(new Error("offline"));
    });
    expect(latest?.error).toBe(true);
    expect(latest?.updatedAt).toBe(stamped);
    expect(latest?.data).toHaveLength(1);
    expect(tileStatus(latest as WidgetSource<unknown[]>, false)).toEqual({
      state: "ready",
      stale: true,
      updatedAt: stamped,
    });
  });
});

describe("store-backed sources report freshness (storeSignals)", () => {
  const AT = Date.UTC(2026, 11, 15, 9, 31);
  const snap = { loaded: true, error: null, syncError: null, offline: false };

  it("is idle without a store and loading before its first answer", () => {
    expect(storeSignals(snap, false, AT)).toEqual({
      loading: false,
      error: false,
      updatedAt: null,
    });
    expect(storeSignals({ ...snap, loaded: false }, true, null)).toEqual({
      loading: true,
      error: false,
      updatedAt: null,
    });
  });

  it("is fresh while reads work", () => {
    const signals = storeSignals(snap, true, AT);
    expect(signals).toEqual({ loading: false, error: false, updatedAt: AT });
    expect(tileStatus(signals, false)).toEqual({ state: "ready", stale: false, updatedAt: AT });
  });

  it("a first load that failed with nothing on the device is the error state", () => {
    const signals = storeSignals({ ...snap, error: "Couldn't load" }, true, AT);
    expect(signals).toEqual({ loading: false, error: true, updatedAt: null });
    expect(tileStatus(signals, true).state).toBe("error");
  });

  it("a later read that failed keeps the tasks, stale since the store was last in step", () => {
    const signals = storeSignals({ ...snap, syncError: "JWT expired" }, true, AT);
    expect(signals).toEqual({ loading: false, error: true, updatedAt: AT });
    expect(tileStatus(signals, false)).toEqual({ state: "ready", stale: true, updatedAt: AT });
  });

  it("offline with the device copy on show is stale too", () => {
    const signals = storeSignals({ ...snap, offline: true }, true, AT);
    expect(tileStatus(signals, false)).toEqual({ state: "ready", stale: true, updatedAt: AT });
  });

  it("never walls tasks on show when no time was ever kept", () => {
    const signals = storeSignals({ ...snap, syncError: "JWT expired" }, true, null);
    expect(tileStatus(signals, false).state).toBe("ready");
  });
});

describe("when the store was last in step (syncedAtFor)", () => {
  const T = Date.UTC(2026, 11, 15, 9, 31, 40);
  const MIN = Date.UTC(2026, 11, 15, 9, 31);
  const inStep = { loaded: true, fromCache: false, error: null, syncError: null, offline: false };

  beforeEach(() => {
    forgetSyncedAt();
    localStorage.clear();
  });

  it("stamps to the minute while in step, keeps it when a read fails or the network goes", () => {
    expect(syncedAtFor("ws1", inStep, T)).toBe(MIN);
    const later = T + 3_600_000;
    expect(syncedAtFor("ws1", { ...inStep, syncError: "JWT expired" }, later)).toBe(MIN);
    expect(syncedAtFor("ws1", { ...inStep, offline: true }, later)).toBe(MIN);
    expect(syncedAtFor("ws2", { ...inStep, offline: true }, T)).toBeNull();
  });

  it("a Home opened from the device copy knows the copy's age", () => {
    syncedAtFor("ws1", inStep, T);
    forgetSyncedAt(); // a new session: only the device remembers
    expect(syncedAtFor("ws1", { ...inStep, fromCache: true }, T + 86_400_000)).toBe(MIN);
  });

  it("is never stamped before the store has answered", () => {
    expect(syncedAtFor("ws1", { ...inStep, loaded: false }, T)).toBeNull();
    expect(syncedAtFor("ws1", { ...inStep, fromCache: true }, T)).toBeNull();
  });
});

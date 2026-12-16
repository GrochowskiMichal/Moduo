// ANW-1 (specs/anw-v1.md decision 3): the app hides every ANW surface while
// the workspace's switch is off, and shows them once a read says it's on:
// after a workspace refresh, or within a minute on its own (AC2). DP-5: the
// minute's read is the leader's client_tick, which carries the switch.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { createElement, type PropsWithChildren } from "react";

import { setTickDepsForTests } from "../../lib/notices/tick";
import { attachConductorUser } from "../../lib/sync/conductor/leader";
import { WorkspaceContext } from "../workspaces/workspace-context";
import { ANW_REFRESH_MS, useAnw, useAnwSwitch } from "./use-anw";

type Reader = { anw: { isEnabled: (workspaceId: string) => Promise<boolean> } };

/** A runtime whose switch answers what `on` says for each workspace, through
 *  a refresh's own read and through the minute's client_tick alike. */
function fakeRuntime(on: Record<string, boolean | "pending" | "fail">) {
  const reads: string[] = [];
  const runtime: Reader = {
    anw: {
      isEnabled: (workspaceId) => {
        reads.push(workspaceId);
        const answer = on[workspaceId];
        if (answer === "pending") return new Promise<boolean>(() => {});
        if (answer === "fail") return Promise.reject(new Error("network"));
        return Promise.resolve(answer === true);
      },
    },
  };
  setTickDepsForTests({
    rpc: async (fn, args) => {
      const workspaceId = String(args.p_workspace_id);
      if (fn !== "client_tick") return { data: null, error: { message: `unexpected ${fn}` } };
      reads.push(workspaceId);
      const answer = on[workspaceId];
      if (answer === "pending") return new Promise(() => {});
      if (answer === "fail") return { data: null, error: { message: "network" } };
      return { data: { seen: { latest: false }, anw: answer === true }, error: null };
    },
  });
  return { runtime, reads, on };
}

// DP-2 (AC5): polls run only for a signed-in person.
beforeEach(() => {
  attachConductorUser("11111111-1111-4111-8111-111111111111");
});

afterEach(() => {
  cleanup();
  attachConductorUser(null);
  setTickDepsForTests(null);
  rs.useRealTimers();
});

describe("useAnwSwitch", () => {
  it("hidden when off, shown after a workspace refresh", async () => {
    const fake = fakeRuntime({ W: false });
    const { result, rerender } = renderHook(
      ({ refresh }: { refresh: number }) => useAnwSwitch(fake.runtime, "W", refresh),
      { initialProps: { refresh: 0 } },
    );
    await waitFor(() => expect(fake.reads.length).toBeGreaterThanOrEqual(1));
    expect(result.current).toBe(false);

    // The operator turns it on; the next workspace refresh reads it.
    fake.on.W = true;
    rerender({ refresh: 1 });
    await waitFor(() => expect(result.current).toBe(true));

    // And off again: hidden again after the next refresh.
    fake.on.W = false;
    rerender({ refresh: 2 });
    await waitFor(() => expect(result.current).toBe(false));
  });

  it("shows the change within a minute without a refresh", async () => {
    rs.useFakeTimers();
    const fake = fakeRuntime({ W: false });
    const { result } = renderHook(() => useAnwSwitch(fake.runtime, "W", 0));
    await act(async () => {
      await rs.advanceTimersByTimeAsync(0);
    });
    expect(result.current).toBe(false);
    expect(ANW_REFRESH_MS).toBeLessThanOrEqual(60_000);

    fake.on.W = true;
    await act(async () => {
      await rs.advanceTimersByTimeAsync(ANW_REFRESH_MS);
    });
    expect(result.current).toBe(true);
  });

  it("stays hidden while the first read is out and when a read fails", async () => {
    const pending = fakeRuntime({ W: "pending" });
    const first = renderHook(() => useAnwSwitch(pending.runtime, "W", 0));
    expect(first.result.current).toBe(false);
    first.unmount();

    const failing = fakeRuntime({ W: "fail" });
    const second = renderHook(() => useAnwSwitch(failing.runtime, "W", 0));
    await waitFor(() => expect(failing.reads.length).toBeGreaterThanOrEqual(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(second.result.current).toBe(false);
  });

  it("never shows one workspace's answer in another", async () => {
    const fake = fakeRuntime({ W1: true, W2: "pending" });
    const { result, rerender } = renderHook(
      ({ ws }: { ws: string }) => useAnwSwitch(fake.runtime, ws, 0),
      { initialProps: { ws: "W1" } },
    );
    await waitFor(() => expect(result.current).toBe(true));
    rerender({ ws: "W2" });
    expect(result.current).toBe(false);
  });

  it("is off and reads nothing when signed out or no workspace is chosen", async () => {
    const fake = fakeRuntime({ W: true });
    const signedOut = renderHook(() => useAnwSwitch(null, "W", 0));
    const none = renderHook(() => useAnwSwitch(fake.runtime, null, 0));
    await act(async () => {
      await Promise.resolve();
    });
    expect(signedOut.result.current).toBe(false);
    expect(none.result.current).toBe(false);
    expect(fake.reads).toEqual([]);
  });
});

describe("useAnw", () => {
  const on = { anwEnabled: true } as never;
  const off = { anwEnabled: false } as never;
  const within =
    (value: never) =>
    ({ children }: PropsWithChildren) =>
      createElement(WorkspaceContext.Provider, { value }, children);

  it("reads the workspace's switch; no D.I. yet", () => {
    expect(renderHook(() => useAnw(), { wrapper: within(on) }).result.current).toEqual({
      enabled: true,
      myDi: null,
    });
    expect(renderHook(() => useAnw(), { wrapper: within(off) }).result.current).toEqual({
      enabled: false,
      myDi: null,
    });
  });
});

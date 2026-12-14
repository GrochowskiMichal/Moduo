// ANW-6 (specs/anw-v1.md AC9): the task panel and the event popover show who
// holds the item's lease and for how long. The minutes move on once a minute;
// nothing renders while ANW is off, without a lease, or once it has expired.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";

import type { ItemLease } from "../../lib/runtime.types.anw";
import { WorkspaceContext } from "../workspaces/workspace-context";
import { LeaseLine, leaseLineText, type LeaseReads } from "./lease-line";

const NOW = new Date("2026-12-01T10:00:00Z").getTime();
const MIN = 60_000;

function lease(over: Partial<ItemLease> = {}): ItemLease {
  return {
    entityType: "task",
    entityId: "T1",
    diId: "D1",
    holderName: "D.I. Anna",
    expiresAt: new Date(NOW + 12 * MIN).toISOString(),
    ...over,
  };
}

/** A runtime whose lease read answers `current`; `change()` plays a realtime event. */
function fakeAnw(initial: ItemLease | null) {
  let current = initial;
  const reads: string[] = [];
  const listeners = new Set<() => void>();
  const anw: LeaseReads = {
    itemLease: (_ws, type, id) => {
      reads.push(`${type}:${id}`);
      return Promise.resolve(current);
    },
    watchLease: (_ws, _type, _id, onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
  return {
    runtime: { anw },
    reads,
    listeners,
    change(next: ItemLease | null) {
      current = next;
      for (const l of listeners) l();
    },
  };
}

function withAnw(enabled: boolean, node: ReactNode) {
  return createElement(
    WorkspaceContext.Provider,
    { value: { anwEnabled: enabled } as never },
    node,
  );
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
  rs.useRealTimers();
});

describe("leaseLineText", () => {
  it("names the holder and the whole minutes left, rounded up", () => {
    expect(leaseLineText(lease(), NOW)).toBe("D.I. Anna · 12 min left");
    expect(leaseLineText(lease(), NOW + 30_000)).toBe("D.I. Anna · 12 min left");
    expect(leaseLineText(lease(), NOW + 11.5 * MIN)).toBe("D.I. Anna · 1 min left");
  });

  it("says 'a D.I.' when the holder's name isn't known", () => {
    expect(leaseLineText(lease({ holderName: null }), NOW)).toBe("a D.I. · 12 min left");
  });

  it("is null once the lease has expired", () => {
    expect(leaseLineText(lease(), NOW + 12 * MIN)).toBeNull();
  });
});

describe("LeaseLine", () => {
  it("shows holder and minutes left", async () => {
    rs.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    rs.setSystemTime(NOW);
    const fake = fakeAnw(lease());
    render(
      withAnw(
        true,
        <LeaseLine runtime={fake.runtime} workspaceId="W" entityType="task" entityId="T1" />,
      ),
    );
    await flush();
    expect(fake.reads).toEqual(["task:T1"]);
    expect(screen.getByText("D.I. Anna · 12 min left")).toBeTruthy();

    // Once a minute the minutes move on (advancing the fake clock moves Date
    // too; setSystemTime would also push the pending tick a minute later).
    act(() => {
      rs.advanceTimersByTime(MIN);
    });
    expect(screen.getByText("D.I. Anna · 11 min left")).toBeTruthy();
  });

  it("renders nothing and reads nothing while ANW is off", async () => {
    const fake = fakeAnw(lease());
    const { container } = render(
      withAnw(
        false,
        <LeaseLine runtime={fake.runtime} workspaceId="W" entityType="task" entityId="T1" />,
      ),
    );
    await flush();
    expect(container.textContent).toBe("");
    expect(fake.reads).toEqual([]);
    expect(fake.listeners.size).toBe(0);
  });

  it("appears and goes with the live lease", async () => {
    rs.useFakeTimers({ toFake: ["Date"] });
    rs.setSystemTime(NOW);
    const fake = fakeAnw(null);
    const { container } = render(
      withAnw(
        true,
        <LeaseLine runtime={fake.runtime} workspaceId="W" entityType="event" entityId="E1" />,
      ),
    );
    await flush();
    expect(container.textContent).toBe("");

    fake.change(lease({ entityType: "event", entityId: "E1", holderName: "D.I. Mike" }));
    await flush();
    expect(screen.getByText("D.I. Mike · 12 min left")).toBeTruthy();

    fake.change(null);
    await flush();
    expect(container.textContent).toBe("");
  });

  it("hides a lease that has run out before the reaper frees it", async () => {
    rs.useFakeTimers({ toFake: ["Date"] });
    rs.setSystemTime(NOW);
    const fake = fakeAnw(lease({ expiresAt: new Date(NOW - MIN).toISOString() }));
    const { container } = render(
      withAnw(
        true,
        <LeaseLine runtime={fake.runtime} workspaceId="W" entityType="task" entityId="T1" />,
      ),
    );
    await flush();
    expect(container.textContent).toBe("");
  });

  it("stops listening when it unmounts", async () => {
    const fake = fakeAnw(null);
    const { unmount } = render(
      withAnw(
        true,
        <LeaseLine runtime={fake.runtime} workspaceId="W" entityType="task" entityId="T1" />,
      ),
    );
    await flush();
    expect(fake.listeners.size).toBe(1);
    unmount();
    expect(fake.listeners.size).toBe(0);
  });
});

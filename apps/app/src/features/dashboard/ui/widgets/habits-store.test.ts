// HW-44 — the habits store shared by the tile, the expanded box and the
// settings' live tile: every tap is written (one write at a time per habit,
// a tap made during the reload too), a failed write rolls back with a toast,
// and a removal hides the habit until the read comes back.
import { afterEach, describe, expect, it, rs } from "@rstest/core";

import type { HabitRow } from "@/lib/runtime.types";

const fake = rs.hoisted(() => ({
  writes: [] as string[][],
  removed: [] as string[],
  fail: false,
  toast: Object.assign(rs.fn(), { error: rs.fn(), success: rs.fn() }),
}));

rs.mock("@/lib/runtime", () => ({
  getRuntime: () => ({
    habits: {
      setChecks: async ({ checks }: { checks: string[] }) => {
        if (fake.fail) throw new Error("offline");
        fake.writes.push(checks);
      },
      remove: async (id: string) => {
        fake.removed.push(id);
      },
    },
  }),
}));
rs.mock("sonner", () => ({ toast: fake.toast }));
rs.mock("@/lib/undo-toast", () => ({ undoToast: () => {} }));

import * as store from "./habits-store";

const { removeHabit, resetHabitsStoreForTests, tickHabit } = store;

const TODAY = "2026-12-15";
const habit: HabitRow = {
  id: "h",
  workspaceId: "ws",
  name: "Stretch",
  emoji: "",
  position: "a",
  checks: [],
  createdAt: "",
  updatedAt: "",
};

const tick = () => new Promise((r) => setTimeout(r, 0));

/** A reload that waits until the test lets it finish. */
function heldReload() {
  let release: () => void = () => {};
  const reload = () =>
    new Promise<void>((r) => {
      release = r;
    });
  return { reload, release: () => release() };
}

afterEach(() => {
  resetHabitsStoreForTests();
  fake.writes.length = 0;
  fake.removed.length = 0;
  fake.fail = false;
  fake.toast.error.mockClear();
});

describe("the habits store", () => {
  it("writes a tap made while the last write's reload is still out", async () => {
    const held = heldReload();
    tickHabit(habit, TODAY, held.reload);
    await tick();
    expect(fake.writes).toEqual([[TODAY]]);
    // Untick while the reload after the first write hasn't come back.
    tickHabit(habit, TODAY, held.reload);
    held.release();
    await tick();
    expect(fake.writes).toEqual([[TODAY], []]);
    held.release();
    await tick();
    expect(store.pendingForTests().checks.h).toBeUndefined();
  });

  it("rolls a failed tick back, with a toast", async () => {
    fake.fail = true;
    tickHabit(habit, TODAY, () => Promise.resolve());
    expect(store.pendingForTests().checks.h).toEqual([TODAY]);
    await tick();
    expect(store.pendingForTests().checks.h).toBeUndefined();
    expect(fake.toast.error).toHaveBeenCalledWith("Couldn't save that tick");
  });

  it("hides a removed habit until the read comes back", async () => {
    const held = heldReload();
    removeHabit("ws", habit, held.reload);
    expect(store.pendingForTests().removed.has("h")).toBe(true);
    await tick();
    expect(fake.removed).toEqual(["h"]);
    held.release();
    await tick();
    expect(store.pendingForTests().removed.has("h")).toBe(false);
  });
});

// HW-44 — Habits' writes, shared by every copy of the widget. The tile, the
// expanded box and the settings' live tile mount together (HW-3), and all of
// them read the one `habits` source, so the unsaved ticks and the habits being
// removed live here, once, not in each copy: two copies never run two write
// loops for one habit, and a tick in the box shows on the tile at once.
//
// The tick is DB-7's serialized flush (the rule in .claude/rules/dashboard.md:
// the tick must not lose writes to its own re-seed). `pending[id]` overrides
// the server's checks until its write settles. There is deliberately no
// blanket re-seed from the source: each habit's writes run one loop at a time,
// rapid taps coalesce, and the override clears only once the server reflects it.

import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { getRuntime } from "@/lib/runtime";
import type { HabitRow } from "@/lib/runtime.types";
import { undoToast } from "@/lib/undo-toast";

import { nextPosition, sortHabits, toggleCheck } from "../../habits";

export interface HabitsPending {
  /** Unsaved checks per habit id: they win over the source's. */
  checks: Readonly<Record<string, readonly string[]>>;
  /** Habits being removed: hidden until the source drops them or Undo brings them back. */
  removed: ReadonlySet<string>;
}

let state: HabitsPending = { checks: {}, removed: new Set() };
const listeners = new Set<() => void>();
const inflight = new Set<string>();

function emit(next: Partial<HabitsPending>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getState(): HabitsPending {
  return state;
}

/** Every copy's view of the unsaved ticks and the habits being removed. */
export function useHabitsPending(): HabitsPending {
  return useSyncExternalStore(subscribe, getState, getState);
}

function setPending(id: string, checks: readonly string[] | undefined): void {
  if (checks === undefined) {
    if (!(id in state.checks)) return;
    const rest = { ...state.checks };
    delete rest[id];
    emit({ checks: rest });
    return;
  }
  emit({ checks: { ...state.checks, [id]: checks } });
}

function setRemoved(id: string, on: boolean): void {
  const next = new Set(state.removed);
  if (on) next.add(id);
  else next.delete(id);
  emit({ removed: next });
}

/** The source's reload: awaitable, so the loop clears an override only after the read. */
export type Reload = () => Promise<unknown>;

async function flush(id: string, reload: Reload): Promise<void> {
  const runtime = getRuntime();
  if (!runtime || inflight.has(id)) return;
  inflight.add(id);
  try {
    // Write the latest wanted checks until they stop changing, then reload and
    // clear the override (only if no newer tap replaced it meanwhile).
    while (true) {
      const target = state.checks[id];
      if (target === undefined) break;
      await runtime.habits.setChecks({ id, checks: [...target] });
      if (state.checks[id] !== target) continue; // a newer tap: write again
      await reload();
      // A tap during the reload: it found this habit in flight, so write it here.
      if (state.checks[id] !== target) continue;
      setPending(id, undefined);
      break;
    }
  } catch {
    setPending(id, undefined);
    toast.error("Couldn't save that tick");
  } finally {
    inflight.delete(id);
  }
}

/** Tick (or untick) today: drawn at once, written in the background. */
export function tickHabit(habit: HabitRow, today: string, reload: Reload): void {
  const base = state.checks[habit.id] ?? habit.checks;
  setPending(habit.id, toggleCheck(base, today));
  void flush(habit.id, reload);
}

/** Add a habit at the end. Resolves false when it couldn't be saved. */
export async function addHabit(
  workspaceId: string | null,
  name: string,
  habits: readonly HabitRow[],
  reload: Reload,
): Promise<boolean> {
  const runtime = getRuntime();
  const trimmed = name.trim();
  if (!runtime || !workspaceId || !trimmed) return false;
  try {
    // Drawn marks replace the emoji (W47): a new habit saves none.
    await runtime.habits.upsert({
      workspaceId,
      name: trimmed,
      emoji: "",
      position: nextPosition(sortHabits(habits)),
    });
    await reload();
    return true;
  } catch {
    toast.error("Couldn't add that habit");
    return false;
  }
}

/** Remove a habit, with Undo (it comes back with its checks). */
export function removeHabit(workspaceId: string | null, habit: HabitRow, reload: Reload): void {
  const runtime = getRuntime();
  if (!runtime || !workspaceId) return;
  setRemoved(habit.id, true);
  void runtime.habits
    .remove(habit.id)
    .then(async () => {
      await reload();
      setRemoved(habit.id, false);
      undoToast(`Removed “${habit.name}”`, {
        onUndo: () => {
          void runtime.habits
            .upsert({
              workspaceId,
              name: habit.name,
              emoji: habit.emoji,
              position: habit.position,
            })
            .then((created) =>
              habit.checks.length > 0
                ? runtime.habits.setChecks({ id: created.id, checks: habit.checks })
                : undefined,
            )
            .then(() => reload())
            .catch(() => toast.error("Couldn't bring that habit back"));
        },
      });
    })
    .catch(() => {
      setRemoved(habit.id, false);
      toast.error("Couldn't remove that habit");
    });
}

/** Tests only: the unsaved ticks and removals right now. */
export function pendingForTests(): HabitsPending {
  return state;
}

/** Tests only: forget every unsaved tick and removal. */
export function resetHabitsStoreForTests(): void {
  state = { checks: {}, removed: new Set() };
  inflight.clear();
  for (const listener of listeners) listener();
}

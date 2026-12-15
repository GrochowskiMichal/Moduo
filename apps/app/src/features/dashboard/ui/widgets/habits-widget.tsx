// HW-44 — W47 Habits (specs/home-widgets.md AC1–AC5, studio-group4.js
// `habitsW`): daily habits with one click to tick today, the last six days and
// the streak. Habits is parked as a module (redraw only), so the tile has no
// module to open: a click expands it. It reads the Home data context's
// `habits` source (DB-7's shared `habits` table: every Habits tile shows the
// same habits); writes go through `habits-store.ts`, shared by every copy.
//
// Drawing: habits-parts.tsx. Expanded: habits-expanded.tsx.

import { useMemo } from "react";

import { useMinuteTick } from "@/features/calendar/ui/use-minute-tick";
import { todayStr } from "@/features/tasks/helpers";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { recentDayLetters, shapeHabits } from "../../habits";
import { SourceGate } from "../../kit/source-gate";
import type { WidgetComponentProps } from "../../registry/types";
import {
  HABITS_EMPTY,
  HABITS_ERROR,
  HABITS_NAME,
  HABITS_NONE_DRAWING,
  type HabitsActions,
  HabitsView,
} from "./habits-parts";
import { addHabit, removeHabit, tickHabit, useHabitsPending } from "./habits-store";

/** The habits as rows (unsaved ticks and removals applied), their source and the actions. */
export function useHabits() {
  const source = useDashboardSource("habits");
  const workspaceId = useDashboardSource("workspaceId");
  const pending = useHabitsPending();
  // "Today" moves at midnight.
  const nowMs = useMinuteTick();
  const today = todayStr(new Date(nowMs));
  const habits = useMemo(
    () =>
      shapeHabits(source.data, today, {
        checksOf: (habit) => pending.checks[habit.id] ?? habit.checks,
        hidden: pending.removed,
      }),
    [source.data, today, pending],
  );
  const letters = useMemo(() => recentDayLetters(today), [today]);
  const actions = useMemo<HabitsActions>(() => {
    const byId = (id: string) => source.data.find((habit) => habit.id === id);
    return {
      tick: (id) => {
        const habit = byId(id);
        if (habit) tickHabit(habit, today, source.reload);
      },
      add: (name) => addHabit(workspaceId, name, source.data, source.reload),
      remove: (id) => {
        const habit = byId(id);
        if (habit) removeHabit(workspaceId, habit, source.reload);
      },
    };
  }, [source.data, source.reload, today, workspaceId]);
  return { habits, letters, source, actions };
}

export function HabitsWidget({ canWrite }: WidgetComponentProps) {
  const { habits, letters, source, actions } = useHabits();
  return (
    <SourceGate
      tile={{ name: HABITS_NAME }}
      source={source}
      // The body draws its own empty state: it has "Add a habit".
      isEmpty={false}
      empty={{ title: HABITS_EMPTY, illustration: HABITS_NONE_DRAWING }}
      errorTitle={HABITS_ERROR}
    >
      {(stale) => (
        <HabitsView
          habits={habits}
          letters={letters}
          canWrite={canWrite}
          actions={actions}
          stale={stale}
        />
      )}
    </SourceGate>
  );
}

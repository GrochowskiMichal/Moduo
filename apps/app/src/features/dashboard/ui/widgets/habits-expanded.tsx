// HW-44 — Habits' expanded view (H23 a, studio `expanded4`): every habit with
// its last four weeks and streak, the clicked one highlighted (H26 a), the
// ring to tick today, Remove on hover and "Add a habit". The source's states
// are the tile's: loading, a first failure with Retry, "Updated" when stale.
// No settings of its own.

import { SourceGate, TileBoxProvider } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { HABITS_EMPTY, HABITS_ERROR, HabitsExpandedView } from "./habits-parts";
import { useHabits } from "./habits-widget";

export function HabitsExpanded({ canWrite, item }: ExpandedSlotProps) {
  const { habits, source, actions } = useHabits();
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: HABITS_EMPTY }}
        errorTitle={HABITS_ERROR}
      >
        {(stale) => (
          <HabitsExpandedView
            habits={habits}
            canWrite={canWrite}
            actions={actions}
            item={item}
            stale={stale}
          />
        )}
      </SourceGate>
    </TileBoxProvider>
  );
}

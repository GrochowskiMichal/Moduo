// HW-35 — Activity's expanded view (H23 a, studio `expanded3`): everything
// that happened as one-line rows, where it happened beside the time, under
// its day, newest first, the clicked row highlighted (H26 a). A row opens what
// it's about. The source's states are the tile's: loading, a first failure
// with Retry, "Updated" when stale, the empty drawing.

import { SourceGate, TileBoxProvider } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { ACTIVITY_EMPTY, ACTIVITY_ERROR, ActivityExpandedView } from "./activity-parts";
import { openActivityRow, useActivity } from "./activity-widget";

export function ActivityExpanded({ item }: ExpandedSlotProps) {
  const { rows, source } = useActivity();
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: ACTIVITY_EMPTY }}
        errorTitle={ACTIVITY_ERROR}
      >
        {(stale) => (
          <ActivityExpandedView rows={rows} stale={stale} item={item} onOpen={openActivityRow} />
        )}
      </SourceGate>
    </TileBoxProvider>
  );
}

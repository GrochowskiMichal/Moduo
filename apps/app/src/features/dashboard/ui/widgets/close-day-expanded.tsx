// HW-16 — Close the day's expanded view (studio `expanded1`'s close body, H23
// a): every open thing as a two-line row with its one step, the clicked row
// highlighted (H26 a), and the button under them. The states are the tile's:
// loading, a first failure with Retry, "Updated" when stale, nothing left
// open with Close the day, and the closed day's time.

import { SourceGate } from "../../kit/source-gate";
import { TileBoxProvider } from "../../kit/tile-box";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { CLOSE_DAY_CLEAR, CLOSE_DAY_ERROR, CloseDayExpandedView } from "./close-day-parts";
import { useCloseDay } from "./close-day-widget";

export function CloseDayExpanded({ widget, canWrite, updateConfig, item }: ExpandedSlotProps) {
  const { items, actions, source, closedAt, canAddNotes, busy } = useCloseDay(
    widget.config,
    canWrite,
    updateConfig,
  );
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: CLOSE_DAY_CLEAR }}
        errorTitle={CLOSE_DAY_ERROR}
      >
        {(stale) => (
          <CloseDayExpandedView
            items={items}
            actions={actions}
            closedAt={closedAt}
            canWrite={canWrite}
            canAddNotes={canAddNotes}
            busy={busy}
            stale={stale}
            item={item}
          />
        )}
      </SourceGate>
    </TileBoxProvider>
  );
}

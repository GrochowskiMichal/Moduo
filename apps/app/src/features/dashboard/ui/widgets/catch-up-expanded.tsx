// HW-25 — Catch up's expanded view (H23 a, studio `expanded2`): everything
// waiting for you as two-line rows, newest first, the clicked row highlighted
// (H26 a), with Reply, Later and Done on hover. A row opens the message. The
// source's states are the tile's: loading, a first failure with Retry,
// "Updated" when stale, the empty drawing, and no access to Chat.

import { SourceGate, TileBoxProvider, WidgetState } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import {
  CATCH_EMPTY,
  CATCH_ERROR,
  CATCH_NO_ACCESS,
  CatchUpEmpty,
  CatchUpExpandedView,
} from "./catch-up-parts";
import { openCatchUpRow, useCatchUp } from "./catch-up-widget";

export function CatchUpExpanded({ widget, item }: ExpandedSlotProps) {
  const { rows, source, access, actions, laterDialog } = useCatchUp(widget.id);
  if (!access) return <WidgetState kind="noAccess" title={CATCH_NO_ACCESS} />;
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: CATCH_EMPTY }}
        errorTitle={CATCH_ERROR}
      >
        {(stale) =>
          rows.length === 0 ? (
            <CatchUpEmpty />
          ) : (
            <CatchUpExpandedView
              rows={rows}
              stale={stale}
              actions={actions}
              item={item}
              onOpen={openCatchUpRow}
            />
          )
        }
      </SourceGate>
      {laterDialog}
    </TileBoxProvider>
  );
}

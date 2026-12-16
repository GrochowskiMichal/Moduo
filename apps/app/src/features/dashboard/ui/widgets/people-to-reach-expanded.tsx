// HW-22 — People to reach's expanded view (H23 a): everyone the tile reads,
// as two-line rows, the clicked row highlighted (H26 a), with Write and Later
// on hover. A row opens the contact. The source's states are the tile's:
// loading, a first failure with Retry, "Updated" when stale, and the empty
// drawing.

import type { ReactNode } from "react";

import type { ReachRow } from "@/features/contacts/reach";

import { SourceGate, TileBoxProvider, TileList, useRowHeights } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { openEntity } from "../../widget-nav";
import {
  REACH_EMPTY,
  REACH_ERROR,
  type ReachActions,
  ReachEmpty,
  ReachPersonRow,
  usePeopleToReach,
  useReachActions,
} from "./people-to-reach-widget";

const openContact = (row: ReachRow) => openEntity("contact", row.contactId);

function All({
  rows,
  actions,
  item,
  stale,
}: {
  rows: readonly ReachRow[];
  actions?: ReachActions;
  item?: string;
  stale: ReactNode;
}) {
  const heights = useRowHeights();
  return (
    <TileList>
      {rows.map((row) => (
        <ReachPersonRow
          key={row.contactId}
          row={row}
          variant={{ lines: 2, height: heights.two }}
          wide={false}
          actions={actions}
          highlight={row.contactId === item}
          onOpen={openContact}
        />
      ))}
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </TileList>
  );
}

export function PeopleToReachExpanded({ widget, canWrite, updateConfig, item }: ExpandedSlotProps) {
  const { rows, source, today } = usePeopleToReach(widget);
  const actions = useReachActions(widget, canWrite, updateConfig, today);
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: REACH_EMPTY }}
        errorTitle={REACH_ERROR}
      >
        {(stale) =>
          rows.length === 0 ? (
            <ReachEmpty />
          ) : (
            <All rows={rows} actions={actions} item={item} stale={stale} />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

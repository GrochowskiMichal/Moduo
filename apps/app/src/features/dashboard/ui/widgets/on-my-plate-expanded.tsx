// HW-21 — On my plate's expanded view (H23 a, the studio's `expanded2`): every
// item waiting on you, oldest first, as two-line rows with their one action
// on hover, the clicked row highlighted (H26 a). A row opens its task or its
// message. The states are the tile's: loading, a first failure with Retry,
// "Updated" when stale, and the empty tray.

import type { ReactNode } from "react";

import { SourceGate, TileBoxProvider, TileList, useRowHeights } from "../../kit";
import type { PlateItem } from "../../on-my-plate";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import {
  openPlateItem,
  PLATE_EMPTY,
  PlateEmpty,
  PlateNoAccess,
  PlateRow,
  useOnMyPlate,
} from "./on-my-plate-widget";

function All({
  items,
  nowMs,
  item,
  stale,
}: {
  items: PlateItem[];
  nowMs: number;
  item?: string;
  stale: ReactNode;
}) {
  const rows = useRowHeights();
  return (
    <TileList>
      {items.map((p) => (
        <PlateRow
          key={p.key}
          item={p}
          variant={{ lines: 2, height: rows.two }}
          nowMs={nowMs}
          onOpen={openPlateItem}
          highlight={p.key === item}
        />
      ))}
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
    </TileList>
  );
}

export function OnMyPlateExpanded({ item }: ExpandedSlotProps) {
  const { items, nowMs, source, access } = useOnMyPlate();
  if (!access) {
    return (
      <TileBoxProvider titleHidden>
        <PlateNoAccess />
      </TileBoxProvider>
    );
  }
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: PLATE_EMPTY }}
        errorTitle="Couldn't load what waits on you"
        now={new Date(nowMs)}
      >
        {(stale) =>
          items.length === 0 ? (
            <PlateEmpty />
          ) : (
            <All items={items} nowMs={nowMs} item={item} stale={stale} />
          )
        }
      </SourceGate>
    </TileBoxProvider>
  );
}

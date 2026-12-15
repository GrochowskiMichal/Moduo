// Recent in the bar's Search (GS-8, SN-3): what you opened last, read once per opening, each
// removable, and Clear recent; a failed read leaves it out, a failed remove puts it back.

import type { SearchRecent } from "@contracts/search";
import { useEffect, useState } from "react";

import type { ModuoRuntime } from "../../../../lib/runtime.types";

const RECENT_LIMIT = 8;

export type FindRecent = {
  rows: SearchRecent[];
  onRemove: (row: SearchRecent) => void;
  onClear: () => void;
};

const sameRow = (a: SearchRecent, b: SearchRecent) =>
  a.entity_type === b.entity_type && a.entity_id === b.entity_id;

export function useFindRecent(
  open: boolean,
  runtime: ModuoRuntime | null,
  workspaceId: string | null,
): FindRecent | null {
  const [rows, setRows] = useState<SearchRecent[]>([]);
  useEffect(() => {
    if (!open || !runtime || !workspaceId) {
      setRows([]);
      return;
    }
    let live = true;
    runtime.spine.recents({ workspaceId, limit: RECENT_LIMIT }).then(
      (r) => {
        if (live) setRows(r);
      },
      () => {
        if (live) setRows([]);
      },
    );
    return () => {
      live = false;
    };
  }, [open, runtime, workspaceId]);

  if (!runtime || !workspaceId) return null;
  return {
    rows,
    onRemove: (row) => {
      const before = rows;
      setRows(before.filter((r) => !sameRow(r, row)));
      runtime.spine
        .forgetRecent({ workspaceId, type: row.entity_type, id: row.entity_id })
        .catch(() => setRows(before));
    },
    onClear: () => {
      const before = rows;
      setRows([]);
      runtime.spine.clearRecents({ workspaceId }).catch(() => setRows(before));
    },
  };
}

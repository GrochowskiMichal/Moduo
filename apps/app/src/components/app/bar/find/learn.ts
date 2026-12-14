// Search learns (SN-12, AC16): opening a result from the bar after typing teaches
// search_all that pick for the query's first letters, so they rank it right after
// exact titles next time. The server keeps the pick (search_op_record_pick) and
// decides what to learn from: an item you can see, a query of two letters or more,
// never an API key. Fire and forget: learning never gets in the way of opening.

import type { SpineRuntime } from "../../../../lib/runtime.types.spine";

export function learnPick(
  spine: Pick<SpineRuntime, "recordPick"> | null | undefined,
  workspaceId: string | null | undefined,
  query: string,
  row: { entity_type: string; entity_id: string },
): void {
  const q = query.trim();
  if (!spine || !workspaceId || q.length < 2) return;
  spine
    .recordPick({ workspaceId, query: q, type: row.entity_type, id: row.entity_id })
    .catch(() => {});
}

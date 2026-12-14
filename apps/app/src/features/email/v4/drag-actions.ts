// The list's side of a drag in Mail v4 (#drag, AC51): a row that is picked takes every
// picked row with it, any other row goes alone. The ids go to the drag store (the right
// panel's targets read them) and the preview reads "Spring campaign: hero photos… and 1
// more".

import type { DragEvent } from "react";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { endV4Drag, startV4Drag } from "./drag-state";
import { fillDragData } from "./drop-panel";
import { emailsLabel } from "./work-port";

/** The rows a drag from `threadId` carries: that one first, then the rest picked. */
export function draggedIds(threadId: string, picked: readonly string[]): string[] {
  return picked.includes(threadId)
    ? [threadId, ...picked.filter((id) => id !== threadId)]
    : [threadId];
}

export function dragActions(rows: readonly MailThreadRow[], picked: readonly string[]) {
  return {
    dragStart(threadId: string, e: DragEvent) {
      const ids = draggedIds(threadId, picked);
      const byId = new Map(rows.map((r) => [r.threadId, r]));
      const dragged = ids.flatMap((id) => byId.get(id) ?? []);
      fillDragData(e, ids);
      startV4Drag(ids, emailsLabel(dragged), dragged);
    },
    dragEnd: endV4Drag,
  };
}

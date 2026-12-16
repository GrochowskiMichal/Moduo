// Home's Notes reads, kept out of dashboard-data-context.tsx (its size limit).
//
// HW-36: Recent notes reads Notes' recently touched notes (`notesV2.recent`)
// while a Recent notes tile (or a saved Notes tile, which opens as it) is placed.
//
// HW-53: Pinned note reads each placed note while a Pinned note tile with a note
// is placed and Notes can be read, again when the placed notes change: the
// note's row, its page's title and its document, through Notes' own read
// (`features/notes/pinned-io.ts`, loaded on demand so Lexical and Yjs stay out
// of Home's first load).

import { useContext } from "react";

import type { RecentNoteRow } from "@/features/notes/home";
import { NO_PINNED_NOTES, pinnedNoteId, type PinnedNotesRead } from "@/features/notes/pinned";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";

import { isKnownKind } from "../engine/grid-engine";
import type { DashboardLayout } from "../engine/types";
import { useSource, type WidgetSource } from "./use-source";

export type { PinnedNotesRead, RecentNoteRow };
export { NO_PINNED_NOTES };

/** Recent notes' read: the 20 notes touched last. */
export function useRecentNotesSource(
  placed: boolean,
  userId: string | null,
  workspaceId: string | null,
): WidgetSource<RecentNoteRow[]> {
  return useSource<RecentNoteRow[]>("notes", placed, userId, workspaceId, [], (rt, ws) =>
    rt.notesV2.recent({ workspaceId: ws, limit: 20 }),
  );
}

/** The notes the placed Pinned note tiles show, sorted, and a stamp of them. */
export function pinnedNoteNeeds(layout: DashboardLayout): { ids: string[]; key: string } {
  const ids = new Set<string>();
  for (const page of layout.pages) {
    for (const w of page.widgets) {
      if (!isKnownKind(w.type) || w.type !== "pinned-note") continue;
      const id = pinnedNoteId(w.config);
      if (id) ids.add(id);
    }
  }
  const sorted = [...ids].sort();
  return { ids: sorted, key: sorted.join(",") };
}

/** Pinned note's read; idle with no note pinned, or without Notes access. */
export function usePinnedNotesSource(
  layout: DashboardLayout,
  userId: string | null,
  workspaceId: string | null,
): WidgetSource<PinnedNotesRead> {
  const notesVisible = useContext(WorkspaceContext)?.modulePermissions.notes !== "none";
  const needs = pinnedNoteNeeds(layout);
  return useSource<PinnedNotesRead>(
    "pinned-notes",
    needs.ids.length > 0 && notesVisible,
    userId,
    workspaceId,
    NO_PINNED_NOTES,
    async (rt, ws) => {
      const { readPinnedNotes } = await import("@/features/notes/pinned-io");
      return readPinnedNotes(rt, ws, needs.ids);
    },
    needs.key,
  );
}

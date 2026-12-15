// HW-36 — W33 Recent notes (specs/home-widgets.md AC1–AC5, studio-group3.js
// `rnotesW`): Notes' recently touched notes, last touched first, each with its
// first line and when it was touched, fitted by height. It reads the Home
// data context's `recentNotes` source (Notes' own `notesV2.recent`).
//
// A click expands the tile on that row (HW-3); ⌘-click, or a click in the
// expanded view, opens the note in Notes, as every note link does
// (`openEntity("note", id)` → /notes?id=). "N more" expands.

import { useMemo } from "react";

import { useMinuteTick } from "@/features/calendar/ui/use-minute-tick";
import { type HomeNote, shapeRecentNotes } from "@/features/notes/home";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { SourceGate } from "../../kit/source-gate";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity } from "../../widget-nav";
import {
  NOTES_NONE_DRAWING,
  RECENT_NOTES_EMPTY,
  RECENT_NOTES_ERROR,
  RECENT_NOTES_NAME,
  RecentNotesView,
} from "./recent-notes-parts";

/** Open a note in Notes. */
export function openRecentNote(note: HomeNote): void {
  openEntity("note", note.id);
}

/** Recent notes' rows for a tile (or its box), and its source. */
export function useRecentNotes() {
  const source = useDashboardSource("recentNotes");
  // "10:31" turns into "Yesterday" at midnight.
  const nowMs = useMinuteTick();
  const notes = useMemo(() => shapeRecentNotes(source.data, new Date(nowMs)), [source.data, nowMs]);
  return { notes, source };
}

export function RecentNotesWidget(_props: WidgetComponentProps) {
  const { notes, source } = useRecentNotes();
  return (
    <SourceGate
      tile={{ name: RECENT_NOTES_NAME }}
      source={source}
      isEmpty={notes.length === 0}
      empty={{ title: RECENT_NOTES_EMPTY, illustration: NOTES_NONE_DRAWING }}
      errorTitle={RECENT_NOTES_ERROR}
    >
      {(stale) => <RecentNotesView notes={notes} stale={stale} onOpen={openRecentNote} />}
    </SourceGate>
  );
}

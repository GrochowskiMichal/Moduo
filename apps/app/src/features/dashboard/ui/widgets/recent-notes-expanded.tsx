// HW-36 — Recent notes' expanded view (H23 a, studio `expanded3`): every
// loaded note as a two-line row, last touched first, the clicked one
// highlighted (H26 a). A row opens the note in Notes. The source's states are
// the tile's: loading, a first failure with Retry, "Updated" when stale, the
// empty drawing. No settings.

import { SourceGate, TileBoxProvider } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import {
  RECENT_NOTES_EMPTY,
  RECENT_NOTES_ERROR,
  RecentNotesExpandedView,
} from "./recent-notes-parts";
import { openRecentNote, useRecentNotes } from "./recent-notes-widget";

export function RecentNotesExpanded({ item }: ExpandedSlotProps) {
  const { notes, source } = useRecentNotes();
  return (
    <TileBoxProvider titleHidden>
      <SourceGate
        source={source}
        isEmpty={false}
        empty={{ title: RECENT_NOTES_EMPTY }}
        errorTitle={RECENT_NOTES_ERROR}
      >
        {(stale) => (
          <RecentNotesExpandedView
            notes={notes}
            stale={stale}
            item={item}
            onOpen={openRecentNote}
          />
        )}
      </SourceGate>
    </TileBoxProvider>
  );
}

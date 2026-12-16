// HW-53 — W32 Pinned note (specs/home-widgets.md AC1–AC5, studio-group5.js
// `pinnedW`): one note's content at 2×2 and 4×4, its checklists ticked from
// the tile in one step. It reads the Home data context's `pinnedNotes` source
// (Notes' own read, `features/notes/pinned-io.ts`); a tick goes through Notes'
// own document write, loaded on demand, then asks every live widget to read
// again (`requestDashboardDataRefresh`). The ring shows the tick at once and
// keeps it until a read made after the write arrives; a tick that fails comes
// undone with a toast.
//
// A click anywhere but a ring or a link expands the tile (HW-3), where the
// note is open in Notes' editor to type in (H83 a). The title and ⌘-click open
// the note in Notes (the catalog's `linkFor`).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  blockText,
  canTick,
  PINNED_COPY,
  type PinnedNote,
  pinnedNoteId,
  withTicks,
} from "@/features/notes/pinned";
import { getRuntime } from "@/lib/runtime";

import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import type { SourceSignals } from "../../kit";
import { SourceGate } from "../../kit/source-gate";
import type { WidgetComponentProps } from "../../registry/types";
import {
  type CheckBlock,
  PinnedNoteGone,
  PinnedNoteUnset,
  PinnedNoteView,
  type ReadOnlyReason,
} from "./pinned-note-parts";

const NO_TICKS: ReadonlyMap<number, boolean> = new Map();

/**
 * Ticks made from Home, shown over the read until a read made after each write
 * lands. A tick that fails comes undone.
 */
export function usePinnedTicks(noteId: string | null, note: PinnedNote | null) {
  const workspaceId = useDashboardSource("workspaceId");
  const [ticks, setTicks] = useState<ReadonlyMap<number, boolean>>(NO_TICKS);
  // Items whose write hasn't finished: their tick stays over any read.
  const pending = useRef(new Map<number, number>());
  const seq = useRef(0);

  // Another note picked: nothing ticked here applies to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the pick changes
  useEffect(() => {
    pending.current = new Map();
    setTicks(NO_TICKS);
  }, [noteId]);

  // A newer read: drop the ticks whose write is done (the read has them now).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a new read arrives
  useEffect(() => {
    setTicks((prev) => {
      if (prev.size === 0) return prev;
      const kept = new Map([...prev].filter(([index]) => pending.current.has(index)));
      return kept.size === prev.size ? prev : kept;
    });
  }, [note]);

  const tick = useCallback(
    (block: CheckBlock, checked: boolean) => {
      const runtime = getRuntime();
      if (!noteId || !runtime || !workspaceId) return;
      const mine = ++seq.current;
      pending.current.set(block.index, mine);
      setTicks((prev) => new Map(prev).set(block.index, checked));
      const settle = (keep: boolean) => {
        if (pending.current.get(block.index) !== mine) return;
        pending.current.delete(block.index);
        if (!keep) {
          setTicks((prev) => {
            const next = new Map(prev);
            next.delete(block.index);
            return next;
          });
        }
      };
      void import("@/features/notes/pinned-io")
        .then(({ tickPinnedCheck }) =>
          tickPinnedCheck(runtime, workspaceId, noteId, {
            index: block.index,
            text: blockText(block),
            checked,
          }),
        )
        .then((outcome) => {
          if (outcome === "changed") toast.error(PINNED_COPY.tickChanged);
          settle(outcome === "done");
        })
        .catch(() => {
          toast.error(PINNED_COPY.tickFailed);
          settle(false);
        })
        .finally(() => requestDashboardDataRefresh());
    },
    [noteId, workspaceId],
  );

  const shown = useMemo(
    () => (note ? { ...note, blocks: withTicks(note.blocks, ticks) } : null),
    [note, ticks],
  );
  return { note: shown, tick };
}

/** The tile's note and the source's signals for it (loading until a read covers it). */
export function usePinnedNote(noteId: string | null) {
  const source = useDashboardSource("pinnedNotes");
  const covered = noteId !== null && source.data.covered.includes(noteId);
  const read = noteId ? source.data.notes[noteId] : undefined;
  // A new pick waits for its own read: loading, or a first failure.
  // A note this client couldn't read is this tile's error (with Try again), never the others'.
  let signals: SourceSignals & { reload: () => Promise<void> } = source;
  if (!covered) signals = { ...source, loading: !source.error, updatedAt: null };
  else if (read?.state === "error")
    signals = { ...source, loading: false, error: true, updatedAt: null };
  return { read: covered && read?.state !== "error" ? read : undefined, signals };
}

/** Why the rings can't be ticked here. */
export function readOnlyReason(canWrite: boolean, note: PinnedNote): ReadOnlyReason {
  if (canTick(canWrite, note)) return null;
  return note.archived ? "archived" : "view";
}

export function PinnedNoteWidget({ widget, canWrite }: WidgetComponentProps) {
  const noteId = pinnedNoteId(widget.config);
  const { read, signals } = usePinnedNote(noteId);
  const live = read?.state === "ok" ? read.note : null;
  const { note, tick } = usePinnedTicks(noteId, live);
  if (!noteId) return <PinnedNoteUnset />;
  return (
    <SourceGate
      tile={{ name: PINNED_COPY.name }}
      source={signals}
      isEmpty={false}
      empty={{ title: PINNED_COPY.empty }}
      errorTitle={PINNED_COPY.error}
    >
      {(stale) =>
        note ? (
          <PinnedNoteView
            note={note}
            readOnly={readOnlyReason(canWrite, note)}
            stale={stale}
            onTick={tick}
          />
        ) : (
          <PinnedNoteGone />
        )
      }
    </SourceGate>
  );
}

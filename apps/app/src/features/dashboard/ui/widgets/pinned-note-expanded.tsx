// HW-53 — Pinned note's expanded view (the studio's `expanded5` pinned branch,
// H83 a): the whole note at reading width, open in Notes' own editor to type
// in, on a sync engine of its own while the box is open (as Mail v4's Note
// view does). A note with a body but no document yet is seeded first, through
// Notes' once-only seed, before the editor mounts (NOTE-FIX-1: an editor on an
// empty document would save an empty body over the stored one). View only, or
// an archived note, opens it read only. Closing the box flushes the editor,
// then asks Home to read again so the tile shows what was typed.

import { type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { NotesEditorBridge } from "@/features/notes/editor/notes-editor-bridge";
import { PINNED_COPY, pinnedNoteId } from "@/features/notes/pinned";
import { NotesSyncEngineV2 } from "@/features/notes/sync/engine-v2";
import { NoteEditor } from "@/features/notes/ui/note-editor";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { useAuth } from "@/providers/auth-provider";

import { requestDashboardDataRefresh } from "../../context/dashboard-data-context";
import { TileBoxProvider, WidgetState } from "../../kit";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { NOTE_EMPTY_DRAWING, NOTE_GONE_DRAWING, NOTE_SET_DRAWING } from "./pinned-note-parts";
import { readOnlyReason, usePinnedNote } from "./pinned-note-widget";

/** Home's bridge: no task lines or page rows from here; Open in Notes does the rest. */
const BRIDGE: NotesEditorBridge = {
  getNoteMeta: () => null,
  openNote: () => {},
  createChildNote: () => null,
  tasks: {
    canEditTasks: false,
    getTask: () => null,
    listLinkableTasks: () => [],
    toggleTask: () => {},
    renameTask: () => {},
    scheduleTaskAt: () => {},
    mintTask: async () => null,
    linkExistingTask: () => {},
    detachTaskLines: () => {},
    detachAndDeleteTask: () => {},
    revertMintIfJustMinted: () => false,
    restoreDetachedTasks: () => {},
    openTaskDetail: () => {},
  },
};

type DocState = "checking" | "ready" | "failed";

/** The note in Notes' editor, on its own engine while the box is open, once it has a document. */
function NoteEditorPane({
  noteId,
  title,
  editable,
}: {
  noteId: string;
  title: string;
  editable: boolean;
}) {
  const { runtime, userId } = useAuth();
  const workspaceId = useContext(WorkspaceContext)?.selectedWorkspaceId ?? null;
  const [docState, setDocState] = useState<DocState>("checking");
  useEffect(() => {
    if (!runtime || !workspaceId) return;
    let alive = true;
    setDocState("checking");
    import("@/features/notes/pinned-io")
      .then(({ ensurePinnedDoc }) => ensurePinnedDoc(runtime, workspaceId, noteId))
      .then((state) => alive && setDocState(state))
      .catch(() => alive && setDocState("failed"));
    return () => {
      alive = false;
    };
  }, [runtime, workspaceId, noteId]);

  const engine = useMemo(
    () =>
      runtime && userId && workspaceId && docState === "ready"
        ? new NotesSyncEngineV2(runtime, workspaceId, () => {}, userId)
        : null,
    [runtime, workspaceId, userId, docState],
  );
  useEffect(() => {
    if (!engine) return;
    return () => {
      // The flush runs in destroy; the tile reads again once it's saved.
      void Promise.resolve(engine.destroy()).finally(() => requestDashboardDataRefresh());
    };
  }, [engine]);
  // The first line is the title: a rename follows it, as in Notes.
  const renamed = useRef(title);
  if (docState === "failed") return <WidgetState kind="error" title={PINNED_COPY.error} />;
  if (!engine || !runtime || !workspaceId) return <WidgetState kind="loading" />;
  return (
    <NoteEditor
      engine={engine}
      workspaceId={workspaceId}
      noteId={noteId}
      editable={editable}
      titleForLabel={title}
      onTitleDerived={(next) => {
        const t = next.trim();
        if (!editable || !t || t === renamed.current) return;
        renamed.current = t;
        void runtime.notesV2.rename({ workspaceId, noteId, title: t }).catch(() => {});
      }}
      bridge={BRIDGE}
      compact
    />
  );
}

export function PinnedNoteExpanded({ widget, canWrite }: ExpandedSlotProps) {
  const noteId = pinnedNoteId(widget.config);
  const { read, signals } = usePinnedNote(noteId);
  let body: ReactNode;
  if (!noteId) {
    body = <WidgetState kind="empty" title={PINNED_COPY.unset} illustration={NOTE_SET_DRAWING} />;
  } else if (read?.state === "gone") {
    body = <WidgetState kind="empty" title={PINNED_COPY.gone} illustration={NOTE_GONE_DRAWING} />;
  } else if (read?.state === "ok") {
    body = (
      <NoteEditorPane
        key={noteId}
        noteId={noteId}
        title={read.note.title}
        editable={readOnlyReason(canWrite, read.note) === null}
      />
    );
  } else if (signals.error) {
    body = <WidgetState kind="error" title={PINNED_COPY.error} />;
  } else if (signals.loading) {
    body = <WidgetState kind="loading" />;
  } else {
    body = <WidgetState kind="empty" title={PINNED_COPY.empty} illustration={NOTE_EMPTY_DRAWING} />;
  }
  return <TileBoxProvider titleHidden>{body}</TileBoxProvider>;
}

// Notes' editor inside Mail v4's right panel (specs/mail-v4.md Assumption 21, MV4-5):
// the note `n` made, on its own sync engine for the workspace while the Note view is
// open (Notes builds one per mount the same way, `use-notes-module.ts`), destroyed when
// it closes. Loaded on demand, so Notes' editor never reaches Mail's first load.

import { type ReactNode, useContext, useEffect, useMemo, useRef } from "react";

import { useAuth } from "@/providers/auth-provider";

import type { NotesEditorBridge } from "../../notes/editor/notes-editor-bridge";
import { NotesSyncEngineV2 } from "../../notes/sync/engine-v2";
import { NoteEditor } from "../../notes/ui/note-editor";
import { WorkspaceContext } from "../../workspaces/workspace-context";

/** Mail's bridge: no task lines or page rows from here; Open in Notes does the rest. */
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

export default function V4NoteEditorPane({
  noteId,
  title,
  titleLine,
  belowTitle,
  fallback,
  takeFocus = false,
}: {
  noteId: string;
  title: string;
  /** Take the keyboard: only for the note `n` just made (else e, j and # type into it). */
  takeFocus?: boolean;
  /** Made with no body, so its document has no title line: the editor writes one. A note
   *  made with a quote (seeded with its title line) or linked earlier gets none, since a
   *  write before the pull lands would race the sync. */
  titleLine: boolean;
  belowTitle: ReactNode;
  /** Shown without a workspace to sync with (signed out, a test). */
  fallback: ReactNode;
}) {
  const { runtime, userId } = useAuth();
  const workspaceId = useContext(WorkspaceContext)?.selectedWorkspaceId ?? null;
  const engine = useMemo(
    () =>
      runtime && userId && workspaceId
        ? new NotesSyncEngineV2(runtime, workspaceId, () => {}, userId)
        : null,
    [runtime, workspaceId, userId],
  );
  useEffect(() => {
    if (!engine) return;
    return () => void engine.destroy();
  }, [engine]);
  // The first line is the title: a rename follows it, as in Notes.
  const renamed = useRef(title);
  if (!engine || !runtime || !workspaceId) return <>{fallback}</>;
  return (
    <NoteEditor
      engine={engine}
      workspaceId={workspaceId}
      noteId={noteId}
      titleForLabel={title}
      repairTitle={titleLine ? title : null}
      onTitleDerived={(next) => {
        const t = next.trim();
        if (!t || t === renamed.current) return;
        renamed.current = t;
        void runtime.notesV2.rename({ workspaceId, noteId, title: t }).catch(() => {});
      }}
      bridge={BRIDGE}
      autoFocus={takeFocus}
      compact
      belowTitle={belowTitle}
    />
  );
}

/**
 * State for the refreshed Notes shell (specs/notes-refresh.md NR-2): the open
 * note (URL-held `?id=`), lazy drafts and the capture shortcuts, the stored
 * sections, and the right panel. Composition lives in notes-shell.tsx.
 */

import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { onCreateNew } from "../../../components/app/create-events";
import { provideNewHere } from "../../../lib/new-here";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { dispatchLayoutPanelsSet, useFeaturePanelState } from "../../layout/panel-events";
import {
  draftFor,
  folderBeside,
  hasPendingNewNote,
  provideNotesSaver,
  requestNewNote,
  startNoteDraft,
  takePendingNewNote,
} from "../bar-new";
import { type Draft, type DraftEvent, draftReducer, hasDraftContent } from "../draft-note";
import { tryDeriveNoteBody } from "../editor/doc-markdown";
import { useNotesModule } from "../hooks/use-notes-module";
import type { Note } from "../model";
import {
  consumeNotesNextPanelDefault,
  type NotesPanelVariantId,
  readNotesPanelVariant,
  writeNotesPanelVariant,
} from "../panel-prefs";
import type { NotesSearch } from "../search";
import { buildSidebarSections } from "../sections";

export type NotesShellState = ReturnType<typeof useNotesShell>;

export function useNotesShell() {
  const { runtime, userId, userEmail, configError } = useAuth();
  const workspace = useWorkspace();
  const { selectedWorkspaceId: workspaceId, modulePermissions } = workspace;
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as NotesSearch;

  const module = useNotesModule(runtime, {
    userId,
    workspaceId,
    modulePermission: modulePermissions.notes,
    withFavorites: true,
  });
  const { notes, favorites, loading, engine, canEdit, degraded } = module;
  const selectedId = search.id ?? null;

  const select = useCallback(
    (id: string | null, replace = false) => {
      void navigate({
        to: "/notes",
        replace,
        search: (prev: Record<string, unknown>) => {
          const next = { ...prev };
          delete next.action;
          if (id) next.id = id;
          else delete next.id;
          return next;
        },
      });
    },
    [navigate],
  );

  // ── lazy drafts (AC3) ──────────────────────────────────────────────────────
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const dispatchDraft = useCallback(
    (event: DraftEvent) => {
      const step = draftReducer(draftRef.current, event);
      draftRef.current = step.draft;
      setDraft(step.draft);
      for (const effect of step.effects) {
        if (effect.type === "discard") void engine?.discardDraft(effect.id);
        else void module.materializeDraft(effect.draft);
      }
    },
    [engine, module.materializeDraft],
  );

  /** A focused new note: in the Inbox (root), under a page (`parentId`), or
   * straight into Pages (`toPages`). Exists only here until its first character.
   * Returns the draft's id (null when this person can't write). */
  const openDraft = useCallback(
    (
      parentId: string | null = null,
      opts: {
        toPages?: boolean;
        replace?: boolean;
        /** The bar's words (SN-9): its title line and the body under it. */
        words?: { title: string; body: string };
      } = {},
    ): string | null => {
      if (!engine || !canEdit || degraded) return null;
      const words = opts.words;
      const typed = Boolean(words && (words.title.trim() || words.body.trim()));
      let id: string;
      if (typed && words) {
        id = startNoteDraft(engine, words);
      } else {
        id = crypto.randomUUID();
        engine.openDraft(id);
      }
      const title = words?.title.trim();
      dispatchDraft({
        type: "open",
        draft: { id, parentId, toPages: opts.toPages, ...(title ? { title } : {}) },
      });
      // Typed words are content already: it's made now, not on the first key.
      if (typed) dispatchDraft({ type: "content", id });
      select(id, opts.replace ?? false);
      return id;
    },
    [engine, canEdit, degraded, dispatchDraft, select],
  );

  useEffect(() => {
    dispatchDraft({ type: "navigate", toId: selectedId });
  }, [selectedId, dispatchDraft]);

  // A new engine (workspace switch, re-sign-in) discarded the old one's
  // drafts: drop ours too, and close it, or its editor would mount on the new
  // engine as an ordinary note and queue a push for a note that never existed.
  const engineRef = useRef(engine);
  useEffect(() => {
    if (engineRef.current === engine) return;
    engineRef.current = engine;
    const stale = draftRef.current;
    if (!stale) return;
    draftRef.current = null;
    setDraft(null);
    if (selectedId === stale.id) select(null, true);
  }, [engine, selectedId, select]);

  // The first real character materializes the draft — exactly once.
  const draftId = draft?.id ?? null;
  useEffect(() => {
    if (!draftId || !engine || !engine.isDraft(draftId)) return;
    const doc = engine.getOrCreateSession(draftId).doc;
    const onUpdate = () => {
      if (hasDraftContent(tryDeriveNoteBody(doc)?.text ?? ""))
        dispatchDraft({ type: "content", id: draftId });
    };
    doc.on("update", onUpdate);
    return () => doc.off("update", onUpdate);
  }, [draftId, engine, dispatchDraft]);

  // Capture: palette / ⌘⇧N (`?action=new`) and ⌘N / the bottom bar's +.
  const openDraftRef = useRef(openDraft);
  useEffect(() => {
    openDraftRef.current = openDraft;
  });
  useEffect(() => {
    if (search.action === "new" && canEdit && !loading) {
      // The bar's ↵ (SN-9) leaves where it goes and what was typed.
      const asked = takePendingNewNote();
      const opened = openDraftRef.current(asked?.folder.parentId ?? null, {
        replace: true,
        toPages: asked?.folder.toPages,
        words: asked ? { title: asked.title, body: asked.body } : undefined,
      });
      // Not opened (the engine isn't up yet): keep the words for the next try.
      if (!opened && asked) requestNewNote(asked);
    }
  }, [search.action, canEdit, loading]);
  // A bar request kept because the engine wasn't up: open it once the engine is.
  useEffect(() => {
    if (search.action !== "new" || !canEdit || loading || !engine || degraded) return;
    if (!hasPendingNewNote()) return;
    const asked = takePendingNewNote();
    if (!asked) return;
    openDraftRef.current(asked.folder.parentId, {
      replace: true,
      toPages: asked.folder.toPages,
      words: { title: asked.title, body: asked.body },
    });
  }, [search.action, canEdit, loading, engine, degraded]);
  useEffect(() => onCreateNew(() => openDraftRef.current(null)), []);

  // Stale deep link: loaded and the id is neither a note nor the draft.
  useEffect(() => {
    // Only against the server's list: the device cache can lack a note made
    // elsewhere, and a reload used to close the note you had open.
    if (loading || !module.listFresh || !selectedId) return;
    if (selectedId === draftId && engine?.isDraft(draftId)) return;
    if (!notes.some((n) => n.id === selectedId)) {
      // Say why the note you followed a link to isn't there.
      toast("That note isn’t available. It may have been deleted, or it isn’t shared with you.");
      select(null, true);
    }
  }, [loading, module.listFresh, selectedId, draftId, notes, select, engine]);

  // Notes reopens where you left it: the last note you had open in this
  // workspace, when you arrive with nothing in the URL.
  const lastKey = userId && workspaceId ? `moduo:notes:last-open:${userId}:${workspaceId}` : null;
  useEffect(() => {
    if (!lastKey || !selectedId || selectedId === draftId) return;
    if (!notes.some((n) => n.id === selectedId && !n.deletedAt)) return;
    try {
      localStorage.setItem(lastKey, selectedId);
    } catch {
      // A lost "last note" only means opening on the empty state.
    }
  }, [lastKey, selectedId, draftId, notes]);
  const resumedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!lastKey || loading || resumedFor.current === lastKey) return;
    if (selectedId || search.action) {
      resumedFor.current = lastKey;
      return;
    }
    let last: string | null = null;
    try {
      last = localStorage.getItem(lastKey);
    } catch {
      resumedFor.current = lastKey;
      return;
    }
    const found = last ? notes.find((n) => n.id === last) : undefined;
    // A device cache that doesn't hold it yet: wait for the server's list
    // before deciding it's gone (a first visit on a new device opened empty).
    if (last && !found && !module.listFresh) return;
    resumedFor.current = lastKey;
    if (found && !found.deletedAt && !found.isArchived) select(found.id, true);
  }, [lastKey, loading, selectedId, search.action, notes, select, module.listFresh]);

  // Opening a note jumps it to the front of the blank-note repair queue.
  useEffect(() => {
    if (loading || !selectedId || selectedId === draftId) return;
    void module.repairNoteNow(selectedId);
  }, [loading, selectedId, draftId, module.repairNoteNow]);

  // ── sections (the draft shows as an Untitled row where it will land) ───────
  const draftNote = useMemo<Note | null>(
    () => (draft && workspaceId ? draftAsNote(draft, workspaceId, userId) : null),
    [draft, workspaceId, userId],
  );
  const sidebarNotes = useMemo(
    () => (draftNote && !notes.some((n) => n.id === draftNote.id) ? [...notes, draftNote] : notes),
    [notes, draftNote],
  );
  const sections = useMemo(
    () => buildSidebarSections({ notes: sidebarNotes, favorites }),
    [sidebarNotes, favorites],
  );
  const selectedNote = useMemo(
    () => (selectedId ? (notes.find((n) => n.id === selectedId) ?? null) : null),
    [notes, selectedId],
  );

  // ── the bar's New (SN-9): "here" is the folder you're in; ⌘↵ saves through this page ──
  const hereRef = useRef({ selectedNote, notes });
  useEffect(() => {
    hereRef.current = { selectedNote, notes };
  });
  useEffect(
    () =>
      provideNewHere("notes", () => ({
        noteFolder: folderBeside(hereRef.current.selectedNote, hereRef.current.notes),
      })),
    [],
  );
  const materializeRef = useRef(module.materializeDraft);
  useEffect(() => {
    materializeRef.current = module.materializeDraft;
  });
  useEffect(() => {
    if (!engine || !canEdit || degraded) return;
    return provideNotesSaver((asked) => {
      const id = startNoteDraft(engine, asked);
      return { id, created: materializeRef.current(draftFor(id, asked)) };
    });
  }, [engine, canEdit, degraded]);

  // ── right panel: closed by default, variant remembered (AC5) ──────────────
  const panels = useFeaturePanelState("notes");
  const [panelVariant, setPanelVariant] = useState<NotesPanelVariantId>("detail");
  useEffect(() => {
    if (!userId || !workspaceId) return;
    setPanelVariant(readNotesPanelVariant(userId, workspaceId));
  }, [userId, workspaceId]);
  useEffect(() => {
    if (!userId || !consumeNotesNextPanelDefault(userId)) return;
    dispatchLayoutPanelsSet({ feature: "notes", left: panels.left, right: false });
    // Once per user, on first mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  const setPanelOpen = useCallback(
    (open: boolean) =>
      dispatchLayoutPanelsSet({ feature: "notes", left: panels.left, right: open }),
    [panels.left],
  );
  const showPanelVariant = useCallback(
    (variant: NotesPanelVariantId) => {
      setPanelVariant(variant);
      if (userId && workspaceId) writeNotesPanelVariant(userId, workspaceId, variant);
      if (!panels.right) setPanelOpen(true);
    },
    [userId, workspaceId, panels.right, setPanelOpen],
  );

  return {
    runtime,
    userId,
    userEmail,
    configError,
    workspace,
    workspaceId,
    module,
    selectedId,
    selectedNote,
    select,
    draft,
    openDraft,
    sections,
    sidebarNotes,
    panelOpen: panels.right,
    setPanelOpen,
    panelVariant,
    showPanelVariant,
  };
}

function draftAsNote(draft: Draft, workspaceId: string, userId: string | null): Note {
  const now = new Date().toISOString();
  return {
    id: draft.id,
    workspaceId,
    createdBy: userId,
    parentId: draft.parentId,
    title: "",
    icon: null,
    // Sorts last among siblings until the real create assigns a position.
    position: "~",
    isArchived: false,
    publishedAt: null,
    publishToken: null,
    docVersion: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    shareMode: draft.parentId ? "inherit" : "custom",
    workspaceShared: false,
    inInbox: draft.parentId === null && !draft.toPages,
    fullWidth: false,
  };
}

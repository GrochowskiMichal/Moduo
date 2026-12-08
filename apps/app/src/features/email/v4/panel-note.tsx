// Mail v4's Note view (specs/mail-v4.md §8, calls 29 a and 57 a; #note): after `n`, the
// Moduo note made from the email opens here on Notes' own editor, its first line the
// subject, "Linked to this email, in Notes → Inbox" under it, the text you had selected
// quoted, then your writing; Open in Notes. "← email" in the title row goes back to the
// view you were on. The editor (Notes' sync engine and Lexical) loads only when a note
// opens (`panel-note-editor.tsx`).

import { Link2 } from "lucide-react";
import { lazy, type ReactNode, Suspense } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";

import { PanelBody } from "./panel-kit";

const NoteEditorPane = lazy(() => import("./panel-note-editor"));

/** A note made with `n` from an email. */
export type V4PanelNote = {
  threadId: string;
  noteId: string;
  title: string;
  quote: string;
  /** Where it lives in Notes ("Inbox"); null when not known (a note linked earlier). */
  place: string | null;
  /** Made with no body: its document has no title line yet, so the editor writes one. */
  titleLine: boolean;
};

export function LinkedLine({ place }: { place: string | null }) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-subtle-foreground">
      <Link2 aria-hidden className="size-icon-sm shrink-0" />
      {place ? `Linked to this email, in Notes → ${place}` : "Linked to this email, in Notes"}
    </p>
  );
}

/** The note without Notes' editor (no workspace, a test): what it was made with. */
function StaticNote({ note }: { note: V4PanelNote }) {
  return (
    <>
      <h3 className="text-md font-semibold break-words text-foreground">{note.title}</h3>
      <LinkedLine place={note.place} />
      {note.quote ? (
        <blockquote className="border-l-2 border-hairline py-1 pl-3 text-sm text-muted-foreground">
          {note.quote}
        </blockquote>
      ) : null}
    </>
  );
}

export function V4NoteView({
  note,
  editor,
  onOpenInNotes,
  noteKey,
  takeFocus = false,
}: {
  note: V4PanelNote | null;
  /** Only right after `n` made this note: moving through the list never lands in it. */
  takeFocus?: boolean;
  /** Notes' editor on this note; false without a workspace (a test, signed out). */
  editor: boolean;
  onOpenInNotes?: (noteId: string) => void;
  noteKey: string;
}) {
  if (!note) {
    return (
      <PanelBody view="note">
        <div className="flex flex-col items-center gap-1 px-2 pt-10 text-center">
          <h3 className="text-sm font-medium text-foreground">No note for this email</h3>
          <p className="text-xs text-muted-foreground">
            Press <Kbd>{noteKey}</Kbd> to make one in Notes, linked to this email.
          </p>
        </div>
      </PanelBody>
    );
  }
  const open = onOpenInNotes ? (
    <Button
      size="sm"
      variant="ghost"
      className="self-start text-muted-foreground hover:text-foreground"
      onClick={() => onOpenInNotes(note.noteId)}
    >
      Open in Notes
    </Button>
  ) : null;
  return (
    <PanelBody view="note" className="gap-3">
      {editor ? (
        <Suspense fallback={<NoteLoading />}>
          <NoteEditorPane
            key={note.noteId}
            noteId={note.noteId}
            title={note.title}
            titleLine={note.titleLine}
            takeFocus={takeFocus}
            belowTitle={<LinkedLine place={note.place} />}
            fallback={<StaticNote note={note} />}
          />
        </Suspense>
      ) : (
        <StaticNote note={note} />
      )}
      {open}
    </PanelBody>
  );
}

function NoteLoading(): ReactNode {
  return (
    <div aria-busy className="flex flex-col gap-2">
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-3 w-3/5" />
      <Skeleton className="h-3 w-full" />
    </div>
  );
}

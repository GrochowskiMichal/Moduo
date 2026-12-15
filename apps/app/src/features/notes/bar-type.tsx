// New → Note in the bar (specs/search-and-new.md §4.3, AC24, AC26, SN-9; frame #new-note).
// The line is the title; ⇧↵ adds a body line under it. Where it lands is the folder you're
// in (beside the open note; your Inbox from anywhere else), changeable in Notes. ↵ opens
// it in Notes' editor; ⌘↵ saves it there and keeps the bar for the next one. An empty line
// offers "Start from": a blank note (Notes has no note templates yet).

import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, CornerDownRight, FileText, Plus } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";

import { buttonVariants } from "../../components/ui/button";
import { ChipButton, ChipHint } from "../../components/ui/chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { cn } from "../../lib/utils";
import { useAuth } from "../../providers/auth-provider";
import { useWorkspace } from "../../providers/workspace-provider";
import { openReferenceFull } from "../spine/references/open";
import {
  INBOX_FOLDER,
  type NoteFolder,
  NoteSaveRefused,
  PAGES_FOLDER,
  quickSaveNote,
  requestNewNote,
} from "./bar-new";

export type NoteNewBodyProps = {
  token: ReactNode;
  tabsRow: ReactNode;
  draft: string;
  onDraftChange: (draft: string) => void;
  onDone: () => void;
  /** Notes' "here" (the folder you're in); absent when Notes isn't open. */
  here: NoteFolder | undefined;
};

const sameFolder = (a: NoteFolder, b: NoteFolder) =>
  a.parentId === b.parentId && a.toPages === b.toPages;

/** The places a new note can go from here: the folder you're in, then Inbox and Pages. */
export function noteFolders(here: NoteFolder | undefined): NoteFolder[] {
  // Off Notes it can only be your Inbox: Pages and folders keep an order Notes reads.
  if (!here) return [INBOX_FOLDER];
  const out = here.parentId ? [here] : [];
  return [...out, INBOX_FOLDER, PAGES_FOLDER];
}

export function NoteNewBody({
  token,
  tabsRow,
  draft,
  onDraftChange,
  onDone,
  here,
}: NoteNewBodyProps) {
  const navigate = useNavigate();
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId } = useWorkspace();
  const folders = noteFolders(here);
  const [folder, setFolder] = useState<NoteFolder>(here ?? INBOX_FOLDER);
  const [line, setLine] = useState(draft);
  const [body, setBody] = useState<string | null>(null);
  const lineRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const type = (next: string) => {
    setLine(next);
    onDraftChange(next);
  };

  /** ↵: open it in Notes' editor, where it lands (blank when nothing was typed). */
  const open = () => {
    requestNewNote({ folder, title: line, body: body ?? "" });
    onDraftChange("");
    onDone();
    void navigate({ to: "/notes", search: { action: "new" } });
  };

  /** ⌘↵: save it where it lands and keep the bar for the next one. */
  const save = () => {
    if (!runtime || !workspaceId || !userId) return;
    let made: ReturnType<typeof quickSaveNote>;
    try {
      made = quickSaveNote({
        runtime,
        workspaceId,
        userId,
        note: { folder, title: line, body: body ?? "" },
      });
    } catch (e) {
      toast.error(`Couldn't save ${line.trim()}.`, {
        description: e instanceof Error ? e.message : undefined,
      });
      return;
    }
    if (!made) {
      lineRef.current?.focus();
      return;
    }
    const title = line.trim();
    const words = { line, body };
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const toastId = toast(title, {
      description: offline ? `Waiting to sync, in ${folder.label}` : `Note in ${folder.label}`,
      action: { label: "Open", onClick: () => openReferenceFull({ type: "note", id: made.id }) },
    });
    made.saved.catch((e: unknown) => {
      toast.dismiss(toastId);
      // Not saved: the words come back while the bar is still empty, so nothing typed is lost.
      if (lineRef.current?.value === "" && !bodyRef.current?.value) {
        type(words.line);
        setBody(words.body);
      }
      if (e instanceof NoteSaveRefused) return;
      toast.error(`Couldn't save ${title}.`, {
        description: e instanceof Error ? e.message : undefined,
      });
    });
    type("");
    setBody(null);
    lineRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    if (e.shiftKey && !(e.metaKey || e.ctrlKey)) {
      // ⇧↵ in the title starts the body line; in the body it's a new line.
      if (e.currentTarget === lineRef.current) {
        e.preventDefault();
        setBody((b) => b ?? "");
        requestAnimationFrame(() => bodyRef.current?.focus());
      }
      return;
    }
    e.preventDefault();
    if (e.metaKey || e.ctrlKey) save();
    else open();
  };

  return (
    <div className="flex flex-col" data-slot="bar-new-note">
      <div className="flex min-w-0 items-start gap-2 px-3 pt-2.5 pb-1">
        {token}
        <input
          ref={lineRef}
          // The bar opened on Note: the line is where you type.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Note title"
          placeholder="Title, or ↵ for a blank note"
          className="min-h-(--ctrl-h-lg) min-w-0 flex-1 bg-transparent py-2 font-display text-xl text-foreground outline-none placeholder:text-muted-foreground"
        />
        <FolderMenu folder={folder} folders={folders} onPick={setFolder} />
      </div>
      {body !== null ? (
        <textarea
          ref={bodyRef}
          value={body}
          rows={2}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Note body"
          placeholder="Body"
          className="mx-3 min-h-(--ctrl-h-lg) resize-none bg-transparent py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      ) : null}
      {tabsRow}
      <div data-slot="bar-adds" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-2.5">
        {body === null ? (
          <ChipButton
            offer
            icon={Plus}
            onClick={() => {
              setBody("");
              requestAnimationFrame(() => bodyRef.current?.focus());
            }}
          >
            Body
            <ChipHint>⇧↵</ChipHint>
          </ChipButton>
        ) : null}
      </div>
      {line.trim() === "" && !body ? (
        <div
          data-slot="bar-start-from"
          className="flex flex-col border-t border-hairline px-1.5 py-1.5"
        >
          <p className="px-1.5 pb-1 text-xs text-muted-foreground">Start from</p>
          <button
            type="button"
            onClick={open}
            className="flex h-(--row-h) items-center gap-2 rounded-md bg-state-active px-1.5 text-start text-sm text-foreground hover:bg-state-active-hover"
          >
            <FileText aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
            <span className="truncate">Blank note</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Where it lands, at the line's right: one place, or a menu of them. */
function FolderMenu({
  folder,
  folders,
  onPick,
}: {
  folder: NoteFolder;
  folders: NoteFolder[];
  onPick: (folder: NoteFolder) => void;
}) {
  const chip = cn(
    buttonVariants({ variant: "outline", size: "sm" }),
    "max-w-48 shrink-0 gap-1.5 text-muted-foreground",
  );
  if (folders.length < 2) {
    return (
      <span data-slot="capture-destination" className={cn(chip, "pointer-events-none")}>
        <CornerDownRight aria-hidden />
        <span className="truncate">{folder.label}</span>
      </span>
    );
  }
  const key = (f: NoteFolder) => `${f.parentId ?? ""}:${f.toPages ? "pages" : "inbox"}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-slot="capture-destination"
          aria-label={`Goes to ${folder.label}`}
          className={chip}
        >
          <CornerDownRight aria-hidden />
          <span className="truncate">{folder.label}</span>
          <ChevronDown aria-hidden className="size-icon-xs" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuRadioGroup
          value={key(folder)}
          onValueChange={(value) => {
            const next = folders.find((f) => key(f) === value);
            if (next && !sameFolder(next, folder)) onPick(next);
          }}
        >
          {folders.map((f) => (
            <DropdownMenuRadioItem key={key(f)} value={key(f)}>
              {f.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

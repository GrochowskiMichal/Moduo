// Move (m) in Mail v4 (MV4-9, AC59, 2a:places-move): "Move 1 conversation", a field that
// filters the account's folders as you type ("inv" finds Invoices and Invoices / 2026),
// and "New folder “inv”" when no folder has that name and the engine can make one
// (`createFolder`, optional). Arrows move the highlight, ↵ moves (or makes the folder and
// moves), Esc or Cancel leaves. With v4 off, today's dialog (AC72).

import { Folder, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import type { MailEngine, MailMailbox } from "@/lib/runtime.types.mail-engine";
import { cn } from "@/lib/utils";

import { MailMoveDialog } from "../ui/mail-move-dialog";
import { folderLabel } from "./folder-menu";

export type MoveChoice = { kind: "folder"; box: MailMailbox } | { kind: "new"; name: string };

/** Places mail can't be moved into by hand. */
const NOT_TARGETS = new Set(["drafts", "sent", "all"]);

/** The folders matching what's typed, then "New folder “inv”" when none is called that. */
export function moveChoices(
  boxes: readonly MailMailbox[],
  query: string,
  canCreate: boolean,
): MoveChoice[] {
  const q = query.trim().toLowerCase();
  const folders = boxes
    .filter((b) => !NOT_TARGETS.has(b.role))
    .filter(
      (b) => !q || folderLabel(b).toLowerCase().includes(q) || b.name.toLowerCase().includes(q),
    )
    .map((box): MoveChoice => ({ kind: "folder", box }));
  // The server's own name counts too: "Trash" is there, shown as Deleted.
  const named = boxes.some((b) => folderLabel(b).toLowerCase() === q || b.name.toLowerCase() === q);
  return canCreate && q && !named ? [...folders, { kind: "new", name: query.trim() }] : folders;
}

export const moveTitle = (n: number) => `Move ${n} ${n === 1 ? "conversation" : "conversations"}`;

function ChoiceRow({
  choice,
  on,
  account,
  onPick,
  onHover,
}: {
  choice: MoveChoice;
  on: boolean;
  account: string;
  onPick: () => void;
  onHover: () => void;
}) {
  const label = choice.kind === "new" ? `New folder “${choice.name}”` : folderLabel(choice.box);
  return (
    <button
      type="button"
      role="option"
      aria-selected={on}
      data-move-choice={choice.kind === "new" ? "new" : choice.box.id}
      onClick={onPick}
      onMouseMove={onHover}
      className={cn(
        "flex h-(--row-h) w-full items-center gap-2.5 rounded-md px-2 text-left text-sm text-foreground outline-none",
        on ? "bg-state-active" : "hover:bg-state-hover",
      )}
    >
      {choice.kind === "new" ? (
        <Plus aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
      ) : (
        <Folder aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {on && choice.kind === "folder" ? (
        <span className="shrink-0 text-xs text-subtle-foreground">{account}</span>
      ) : null}
    </button>
  );
}

export function V4MoveDialog({
  count,
  boxes,
  account,
  canCreate,
  onMove,
  onCreate,
  onClose,
}: {
  count: number;
  boxes: readonly MailMailbox[];
  /** The account's name, beside the highlighted folder. */
  account: string;
  canCreate: boolean;
  onMove: (mailboxId: string) => void;
  /** Makes the folder and moves there; while it runs, nothing else can be picked. */
  onCreate: (name: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  // A ref as well as state: two ↵ in one tick come before the re-render.
  const making = useRef(false);
  const [busy, setBusy] = useState(false);
  const choices = moveChoices(boxes, query, canCreate);
  const index = Math.min(at, Math.max(0, choices.length - 1));
  const create = (name: string) => {
    making.current = true;
    setBusy(true);
    void Promise.resolve(onCreate(name)).finally(() => {
      making.current = false;
      setBusy(false);
    });
  };
  const pick = (c: MoveChoice | undefined) => {
    if (!c || making.current) return;
    if (c.kind === "new") create(c.name);
    else onMove(c.box.id);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setAt((index + step + choices.length) % Math.max(1, choices.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(choices[index]);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent showCloseButton={false} className="w-96 gap-3 p-4" data-mail-move>
        <DialogHeader>
          <DialogTitle className="text-base">{moveTitle(count)}</DialogTitle>
          <DialogDescription className="sr-only">
            Type to find a folder, or make a new one.
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          aria-label="Folder"
          placeholder="Move to…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={onKey}
        />
        <div role="listbox" aria-label="Folders" className="flex max-h-72 flex-col overflow-y-auto">
          {choices.length === 0 ? (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">No folder is called that.</p>
          ) : (
            choices.map((c, i) => (
              <ChoiceRow
                key={c.kind === "new" ? "new" : c.box.id}
                choice={c}
                on={i === index}
                account={account}
                onPick={() => pick(c)}
                onHover={() => setAt(i)}
              />
            ))
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={choices.length === 0 || busy}
            onClick={() => pick(choices[index])}
            className="gap-1.5"
          >
            Move
            <Kbd>↵</Kbd>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The page's Move: v4's dialog, or today's with v4 off (AC72). */
export function MoveSlot({
  v4,
  engine,
  move,
  accountName,
  onClose,
  onPick,
}: {
  v4: boolean;
  engine: MailEngine | null;
  move: { ids: string[]; boxes: MailMailbox[] } | null;
  accountName: (accountId: string) => string;
  onClose: () => void;
  onPick: (ids: string[], mailboxId: string) => void;
}) {
  if (!move) return null;
  const done = (mailboxId: string) => {
    onClose();
    onPick(move.ids, mailboxId);
  };
  if (!v4) return <MailMoveDialog mailboxes={move.boxes} onClose={onClose} onPick={done} />;
  const accountId = move.boxes[0]?.accountId ?? null;
  const create = engine?.createFolder;
  return (
    <V4MoveDialog
      count={move.ids.length}
      boxes={move.boxes}
      account={accountId ? accountName(accountId) : ""}
      canCreate={!!create && !!accountId}
      onMove={done}
      onCreate={(name) => {
        if (!create || !accountId) return;
        return create.call(engine, { accountId, name }).then(
          (box) => done(box.id),
          () => {
            onClose();
            toast.error("Couldn't make the folder.");
          },
        );
      }}
      onClose={onClose}
    />
  );
}

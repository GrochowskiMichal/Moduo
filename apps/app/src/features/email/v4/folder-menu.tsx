// Folders you made (MV4-9, AC59): an account's folder of role `custom` can be renamed in
// place and deleted from its menu in the left panel. Delete asks first, in the page, and
// says what happens to the mail in it: it moves to the account's Archive, none is deleted.
// Both are optional engine methods (`renameFolder`, `deleteFolder`); without them a folder
// has no menu.

import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { MenuKit } from "@/components/ui/nav-row";
import type { MailMailbox } from "@/lib/runtime.types.mail-engine";

export type FolderOps = {
  onRenameFolder?: (mailboxId: string, name: string) => void;
  onDeleteFolder?: (mailboxId: string) => void;
};

/** An account's own Trash, Junk, Sent… go by the names Mail's places use, so the row
 *  and the page it opens agree (Mike's list 16: "Trash" opened a page titled "Deleted"). */
const ROLE_LABELS: Partial<Record<MailMailbox["role"], string>> = {
  inbox: "Inbox",
  sent: "Sent",
  drafts: "Drafts",
  archive: "Archive",
  all: "All mail",
  trash: "Deleted",
  spam: "Spam",
};

/** "Invoices / 2026": a folder you made by its whole path; a role's folder by its place's name. */
export const folderLabel = (b: Pick<MailMailbox, "name" | "path" | "role">) =>
  b.role === "custom"
    ? b.path
      ? b.path.split("/").join(" / ")
      : b.name
    : (ROLE_LABELS[b.role] ?? b.name);

/** "Invoices / 2027" typed over the path names the folder "2027". */
export const leafName = (typed: string) => typed.split("/").at(-1)?.trim() ?? typed.trim();

/** What deleting says about the mail in it. */
export function deleteFolderLine(b: Pick<MailMailbox, "total">, account: string): string {
  if (b.total === 0) return "It's empty. Nothing else changes.";
  const n = b.total === 1 ? "Its 1 conversation moves" : `Its ${b.total} conversations move`;
  return `${n} to Archive in ${account}. Nothing is deleted.`;
}

/** A folder's row props: rename in place, and Delete folder… asking first. */
export function useFolderMenu(ops: FolderOps, account: string) {
  const [deleting, setDeleting] = useState<MailMailbox | null>(null);
  const rowProps = (b: MailMailbox) => {
    if (b.role !== "custom") return {};
    const { onRenameFolder: rename, onDeleteFolder: remove } = ops;
    return {
      // The row shows the whole path ("Invoices / 2026"); a rename names the folder itself.
      // "Invoices/" names nothing: refused, the folder keeps its name.
      onRename: rename
        ? (name: string) => {
            const leaf = leafName(name);
            if (leaf) rename(b.id, leaf);
          }
        : undefined,
      menu:
        rename || remove
          ? (kit: MenuKit) => (
              <>
                {rename ? <kit.Item onSelect={kit.rename}>Rename</kit.Item> : null}
                {remove ? (
                  <kit.Item variant="destructive" onSelect={kit.afterClose(() => setDeleting(b))}>
                    Delete folder…
                  </kit.Item>
                ) : null}
              </>
            )
          : undefined,
    };
  };
  const box = deleting;
  const remove = ops.onDeleteFolder;
  const dialog = (
    <AlertDialog open={box !== null} onOpenChange={(o) => (o ? null : setDeleting(null))}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete the folder {box ? folderLabel(box) : ""}?</AlertDialogTitle>
          <AlertDialogDescription>
            {box ? deleteFolderLine(box, account) : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (box && remove) remove(box.id);
              setDeleting(null);
            }}
          >
            Delete folder
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { rowProps, dialog };
}

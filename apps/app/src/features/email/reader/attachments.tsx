// The reader's attachments strip (MR-10, AC17): one chip per real attachment.
// Space on a focused chip opens the Quick-Look-style preview; dragging a chip
// gives Finder the file (`DownloadURL`) and a Moduo task or day a link to the
// thread (`application/x-moduo-entity`).

import { type DragEvent, type KeyboardEvent, useState } from "react";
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
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import type { MailAttachment } from "@/lib/runtime.types.mail-engine";

import { MiddleTruncate } from "../ui/middle-truncate";
import { ATTACHMENT_TYPE_LABEL, attachmentType } from "../views/attachments-model";

export const MODUO_ENTITY_MIME = "application/x-moduo-entity";

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** The dataTransfer entries a dragged attachment carries. */
export function attachmentDragPayload(
  a: MailAttachment,
  ctx: { threadId: string; messageId: string; fileUrl?: string | null },
): Record<string, string> {
  const out: Record<string, string> = {
    [MODUO_ENTITY_MIME]: JSON.stringify({
      type: "email_thread",
      id: ctx.threadId,
      label: a.filename,
    }),
    "text/plain": a.filename,
  };
  if (ctx.fileUrl) out.DownloadURL = `${a.mime}:${a.filename}:${ctx.fileUrl}`;
  return out;
}

export type AttachmentStripProps = {
  attachments: readonly MailAttachment[];
  threadId: string;
  messageId: string;
  /** The attachment's local file URL once cached (Finder drags need it). */
  fileUrl?: (a: MailAttachment) => string | null;
  /** An inline URL the preview can show (the engine's `data:` URL); falls back to `fileUrl`. */
  previewUrl?: (a: MailAttachment) => string | null;
  onPreview?: (a: MailAttachment) => void;
  onOpen?: (a: MailAttachment) => void;
  /** The preview's "Show in Finder" (desktop); absent, the preview has no action. */
  onReveal?: (a: MailAttachment) => Promise<void>;
};

export function AttachmentStrip({
  attachments,
  threadId,
  messageId,
  fileUrl,
  previewUrl: inlineUrl,
  onPreview,
  onOpen,
  onReveal,
}: AttachmentStripProps) {
  const [preview, setPreview] = useState<MailAttachment | null>(null);
  const files = attachments.filter((a) => !a.isInline);
  if (files.length === 0) return null;

  const showPreview = (a: MailAttachment) => {
    setPreview(a);
    onPreview?.(a);
  };
  const onKeyDown = (a: MailAttachment) => (e: KeyboardEvent) => {
    if (e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    showPreview(a);
  };
  const onDragStart = (a: MailAttachment) => (e: DragEvent) => {
    const payload = attachmentDragPayload(a, { threadId, messageId, fileUrl: fileUrl?.(a) });
    for (const [type, value] of Object.entries(payload)) e.dataTransfer.setData(type, value);
    e.dataTransfer.effectAllowed = "copyLink";
  };

  const previewUrl = preview ? (inlineUrl?.(preview) ?? fileUrl?.(preview) ?? null) : null;
  return (
    <>
      <ul aria-label="Attachments" className="flex flex-wrap gap-2">
        {files.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              draggable
              onDragStart={onDragStart(a)}
              onKeyDown={onKeyDown(a)}
              onClick={() => (onOpen ? onOpen(a) : showPreview(a))}
              className="flex items-center gap-2 rounded-md border border-hairline px-2 py-1 text-xs text-foreground hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* Cut in the middle: the version and extension stay (§4, AC18). */}
              <MiddleTruncate text={a.filename} className="max-w-48" />
              <span className="text-muted-foreground">{formatBytes(a.size)}</span>
            </button>
          </li>
        ))}
      </ul>
      <AttachmentPreviewDialog
        attachment={preview}
        previewUrl={previewUrl}
        onClose={() => setPreview(null)}
        onReveal={onReveal}
      />
    </>
  );
}

/** "Show in Finder" on a Mac, "Show in folder" elsewhere. */
export const revealLabel = () => (isMacPlatform() ? "Show in Finder" : "Show in folder");

/** The Quick-Look-style preview: the file's name, its kind and size, an image itself,
 *  and on desktop "Show in Finder" to open or keep the file from there (Mike's list 5).
 *  Mail v4 (MV4-8) opens it from search's file rows with Space. */
export function AttachmentPreviewDialog({
  attachment,
  previewUrl,
  onClose,
  onReveal,
  separator = ", ",
}: {
  attachment: MailAttachment | null;
  previewUrl: string | null;
  onClose: () => void;
  onReveal?: (a: MailAttachment) => Promise<void>;
  separator?: string;
}) {
  const reveal = (a: MailAttachment) => {
    if (!onReveal) return;
    void onReveal(a).then(onClose, () => toast.error("Couldn't get this file. Try again."));
  };
  return (
    <Dialog open={attachment !== null} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent>
        {attachment ? (
          <>
            <DialogHeader>
              <DialogTitle>{attachment.filename}</DialogTitle>
              <DialogDescription>
                {ATTACHMENT_TYPE_LABEL[attachmentType(attachment)]}
                {separator}
                {formatBytes(attachment.size)}
              </DialogDescription>
            </DialogHeader>
            {previewUrl && attachment.mime.startsWith("image/") ? (
              <img
                src={previewUrl}
                alt={attachment.filename}
                className="max-h-96 w-full object-contain"
              />
            ) : null}
            {onReveal ? (
              <DialogFooter>
                <Button onClick={() => reveal(attachment)}>{revealLabel()}</Button>
              </DialogFooter>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

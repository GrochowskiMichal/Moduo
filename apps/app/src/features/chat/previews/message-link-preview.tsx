// The preview card's place under a message (CF-7): the stream row renders this
// once, under the body. It draws nothing for a message that can't have one
// (an event, a deleted or unsent message, a D.I. card, a removed preview, no
// outside link) and nothing while the server is asked, so a message without
// a preview never jumps; the sender gets the ×.

import { toast } from "sonner";

import type { ChatMessage } from "../model";
import { messageOutsideLink } from "./first-link";
import { LinkPreviewCard } from "./link-preview-card";
import { previewShown, removeLinkPreview, useLinkPreview } from "./store";

type PreviewMessage = Pick<
  ChatMessage,
  | "id"
  | "updatedAt"
  | "body"
  | "kind"
  | "deletedAt"
  | "authorId"
  | "sendState"
  | "anwRefType"
  | "linkPreviewHiddenAt"
>;

/** Whether a message can carry a preview at all (before asking the server). */
export function canPreview(message: PreviewMessage): boolean {
  return (
    message.kind === "message" &&
    !message.deletedAt &&
    !message.sendState &&
    !message.anwRefType &&
    !message.linkPreviewHiddenAt
  );
}

/** Remove the preview of the sender's own message, saying so when it fails. */
export function removePreview(messageId: string): void {
  removeLinkPreview(messageId).catch(() => {
    toast("Couldn't remove the preview. Try again.");
  });
}

/** ⋯ → Remove preview: the sender's own message, while its card shows (absent otherwise). */
export function removePreviewVerb(
  messageId: string,
  canWrite: boolean,
  own: boolean,
): (() => void) | undefined {
  if (!canWrite || !own || !previewShown(messageId)) return undefined;
  return () => removePreview(messageId);
}

export function MessageLinkPreview({
  message,
  selfId,
}: {
  message: PreviewMessage;
  selfId: string | null;
}) {
  const link = canPreview(message) ? messageOutsideLink(message) : null;
  const preview = useLinkPreview(message.id, link?.url ?? null);
  if (!link || !preview) return null;
  const own = !!selfId && message.authorId === selfId;
  return (
    <LinkPreviewCard
      preview={preview}
      href={link.url}
      onRemove={own ? () => removePreview(message.id) : undefined}
    />
  );
}

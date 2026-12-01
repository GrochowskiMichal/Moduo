/**
 * The item's line to its approval message (ANW-9; specs/anw-v1.md AC12): a
 * task with a pending proposal shows "D.I. <name> proposes a change", which
 * opens the message in the D.I. channel through chat's deep link. Renders
 * nothing while ANW is off, while the read is out, and when nothing waits.
 */

import { MessageSquareDashed } from "lucide-react";
import { useEffect, useState } from "react";

import { ENTITY_OPEN_EVENT } from "../../lib/entity-open";
import type { AnwRuntime, ItemProposal } from "../../lib/runtime.types.anw";
import { cn } from "../../lib/utils";
import { useAnw } from "./use-anw";

type Reader = { anw?: Pick<AnwRuntime, "itemProposals"> } | null;

/** Opens a message in its conversation (chat's `?c=&m=` deep link). */
export function openProposalMessage(p: Pick<ItemProposal, "channelId" | "messageId">): void {
  window.dispatchEvent(
    new CustomEvent(ENTITY_OPEN_EVENT, {
      detail: { type: "chat_channel", id: p.channelId, messageId: p.messageId },
    }),
  );
}

export function ItemWaitingLine({
  workspaceId,
  entityType,
  entityId,
  runtime,
  className,
}: {
  workspaceId: string;
  entityType: "task";
  entityId: string;
  runtime: Reader;
  className?: string;
}) {
  const { enabled } = useAnw();
  const anw = runtime?.anw;
  // Tagged with the item it was read for, so another item never shows it.
  const [read, setRead] = useState<{ key: string; list: ItemProposal[] } | null>(null);
  const key = `${workspaceId}:${entityType}:${entityId}`;

  useEffect(() => {
    if (!enabled || !anw?.itemProposals) return;
    let active = true;
    anw.itemProposals(workspaceId, entityType, entityId).then(
      (list) => {
        if (active) setRead({ key, list });
      },
      () => {
        // A failed read shows nothing: the message is still in the D.I. channel.
        if (active) setRead({ key, list: [] });
      },
    );
    return () => {
      active = false;
    };
  }, [enabled, anw, workspaceId, entityType, entityId, key]);

  if (!enabled || !read || read.key !== key) return null;
  const first = read.list[0];
  if (!first) return null;
  const more = read.list.length - 1;
  return (
    <button
      type="button"
      data-slot="item-waiting-line"
      onClick={() => openProposalMessage(first)}
      className={cn(
        "flex min-w-0 items-center gap-1.5 self-start rounded-sm text-sm text-muted-foreground",
        "hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <MessageSquareDashed className="size-icon-xs shrink-0" aria-hidden />
      <span className="truncate">
        {first.diName} proposes a change
        {more > 0 ? ` · ${more} more` : ""}
      </span>
      <span className="shrink-0 text-subtle-foreground">· Open</span>
    </button>
  );
}

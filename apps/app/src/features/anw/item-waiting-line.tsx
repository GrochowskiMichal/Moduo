/**
 * The item's line to its approval message (ANW-9; specs/anw-v1.md AC12): a
 * task or event (ANW-10) with a pending proposal shows "D.I. <name> proposes a change", which
 * opens the message in the D.I. channel through chat's deep link. Under it,
 * for a reader who can see the item, the proposal's real before → after
 * (`anw_proposal` answers only them): the chat card can't show it when the
 * item is hidden from some members, and this keeps the card's row still.
 * Re-reads whenever `watch` says the item's proposals moved (the chat feed),
 * so it stays right while the panel is open. Renders nothing while ANW is off,
 * while the read is out, and when nothing waits.
 */

import { MessageSquareDashed } from "lucide-react";
import { useContext, useEffect, useState } from "react";

import { ENTITY_OPEN_EVENT } from "../../lib/entity-open";
import type { AnwProposal, AnwRuntime, ItemProposal } from "../../lib/runtime.types.anw";
import { cn } from "../../lib/utils";
import { WorkspaceContext } from "../workspaces/workspace-context";
import { ProposalChanges } from "./approval-message";
import { useAnw } from "./use-anw";
import type { ProposalWatch } from "./use-proposal-watch";

type Reader = {
  anw?: Pick<AnwRuntime, "itemProposals"> & Partial<Pick<AnwRuntime, "getProposal">>;
} | null;

/** Opens a message in its conversation (chat's `?c=&m=` deep link). */
export function openProposalMessage(p: Pick<ItemProposal, "channelId" | "messageId">): void {
  window.dispatchEvent(
    new CustomEvent(ENTITY_OPEN_EVENT, {
      detail: { type: "chat_channel", id: p.channelId, messageId: p.messageId },
    }),
  );
}

type Read = { key: string; list: ItemProposal[]; detail: AnwProposal | null };

export function ItemWaitingLine({
  workspaceId,
  entityType,
  entityId,
  runtime,
  watch,
  className,
}: {
  workspaceId: string;
  entityType: "task" | "event";
  entityId: string;
  runtime: Reader;
  /** The live signal (`useProposalWatch`); without it the line reads once. */
  watch?: ProposalWatch;
  className?: string;
}) {
  const { enabled } = useAnw();
  const members = useContext(WorkspaceContext)?.members;
  const anw = runtime?.anw;
  // Tagged with the item it was read for, so another item never shows it.
  const [read, setRead] = useState<Read | null>(null);
  const key = `${workspaceId}:${entityType}:${entityId}`;

  useEffect(() => {
    if (!enabled || !anw?.itemProposals) return;
    let active = true;
    let seq = 0;
    const load = async () => {
      const mine = ++seq;
      let list: ItemProposal[];
      try {
        list = await anw.itemProposals(workspaceId, entityType, entityId);
      } catch {
        // A failed read keeps the last answer (none at first): the message is
        // still in the D.I. channel.
        if (active && mine === seq)
          setRead((prev) => (prev?.key === key ? prev : { key, list: [], detail: null }));
        return;
      }
      const first = list[0];
      // Before → after only for a reader anw_proposal answers (it can see the item).
      const detail =
        first && anw.getProposal
          ? await anw.getProposal(workspaceId, first.id).catch(() => null)
          : null;
      if (active && mine === seq) setRead({ key, list, detail });
    };
    void load();
    const stop = watch?.(() => void load());
    return () => {
      active = false;
      stop?.();
    };
  }, [enabled, anw, workspaceId, entityType, entityId, key, watch]);

  if (!enabled || !read || read.key !== key) return null;
  const first = read.list[0];
  if (!first) return null;
  const more = read.list.length - 1;
  const detail = read.detail?.id === first.id ? read.detail : null;
  const nameOf = (id: string) => {
    const m = members?.find((x) => x.userId === id);
    return m ? m.displayName?.trim() || "Member" : null;
  };
  const line = (
    <button
      type="button"
      data-slot="item-waiting-line"
      onClick={() => openProposalMessage(first)}
      className={cn(
        "flex min-w-0 items-center gap-1.5 self-start rounded-sm text-sm text-muted-foreground",
        "hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        detail ? undefined : className,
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
  // A delete changes no field: say what it does (decision 14 keeps it out of the message).
  const deletes = detail?.opName.endsWith("_delete") ?? false;
  if (!detail || (detail.changes.length === 0 && !deletes && !detail.reason)) return line;
  return (
    <div data-slot="item-waiting" className={cn("flex min-w-0 flex-col gap-1", className)}>
      {line}
      {detail.reason ? (
        <p className="pl-5 text-xs break-words text-muted-foreground">
          <span className="text-subtle-foreground">Why: </span>
          {detail.reason}
        </p>
      ) : null}
      {deletes ? (
        <p className="pl-5 text-xs text-foreground">
          {detail.opName.includes("occurrence")
            ? "Deletes this occurrence"
            : `Deletes this ${entityType === "event" ? "event" : "task"}`}
        </p>
      ) : null}
      <ProposalChanges
        className="pl-5 text-xs"
        nameOf={nameOf}
        changes={detail.changes.map((c) => ({
          ...c,
          hasBefore: detail.entityId !== null,
        }))}
      />
    </div>
  );
}

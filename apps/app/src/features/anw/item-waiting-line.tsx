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

import { useContext, useEffect, useState } from "react";

import { ENTITY_OPEN_EVENT } from "../../lib/entity-open";
import type { AnwProposal, AnwRuntime, ItemProposal } from "../../lib/runtime.types.anw";
import { cn } from "../../lib/utils";
import { WorkspaceContext } from "../workspaces/workspace-context";
import { AgentAvatar } from "./agent-avatar";
import { ProposalChanges } from "./approval-message";
import { crewLabel } from "./crew-label";
import { useCrew } from "./di-names";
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

/** Reads the item's waiting proposals (and the first one's detail), tagged with the item. */
function useItemProposals(
  enabled: boolean,
  anw: NonNullable<Reader>["anw"],
  workspaceId: string,
  entityType: "task" | "event",
  entityId: string,
  watch: ProposalWatch | undefined,
): Read | null {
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

  return enabled && read?.key === key ? read : null;
}

function WaitingButton({
  first,
  more,
  className,
}: {
  first: ItemProposal;
  more: number;
  className?: string;
}) {
  const crew = useCrew();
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
      <AgentAvatar di diId={first.diId} name={first.diName} />
      <span className="truncate">
        {crewLabel(crew, first.diId, first.diName)} proposes a change
        {more > 0 ? ` · ${more} more` : ""}
      </span>
      <span className="shrink-0 text-subtle-foreground">· Open</span>
    </button>
  );
}

/** What a delete does (decision 14 keeps it out of the message): it changes no field. */
function deleteLabel(opName: string, entityType: "task" | "event"): string {
  if (opName.includes("occurrence")) return "Deletes this occurrence";
  return `Deletes this ${entityType === "event" ? "event" : "task"}`;
}

function WaitingDetail({
  detail,
  deletes,
  entityType,
}: {
  detail: AnwProposal;
  deletes: boolean;
  entityType: "task" | "event";
}) {
  const members = useContext(WorkspaceContext)?.members;
  const nameOf = (id: string) => {
    const m = members?.find((x) => x.userId === id);
    return m ? m.displayName?.trim() || "Member" : null;
  };
  return (
    <>
      {detail.reason ? (
        <p className="pl-5 text-xs break-words text-muted-foreground">
          <span className="text-subtle-foreground">Why: </span>
          {detail.reason}
        </p>
      ) : null}
      {deletes ? (
        <p className="pl-5 text-xs text-foreground">{deleteLabel(detail.opName, entityType)}</p>
      ) : null}
      <ProposalChanges
        className="pl-5 text-xs"
        nameOf={nameOf}
        changes={detail.changes.map((c) => ({
          ...c,
          hasBefore: detail.entityId !== null,
        }))}
      />
    </>
  );
}

function hasDetailToShow(detail: AnwProposal, deletes: boolean): boolean {
  return detail.changes.length > 0 || deletes || Boolean(detail.reason);
}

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
  const read = useItemProposals(enabled, runtime?.anw, workspaceId, entityType, entityId, watch);
  const first = read?.list[0];
  if (!read || !first) return null;
  const more = read.list.length - 1;
  const detail = read.detail?.id === first.id ? read.detail : null;
  const deletes = detail?.opName.endsWith("_delete") ?? false;
  if (!detail || !hasDetailToShow(detail, deletes))
    return <WaitingButton first={first} more={more} className={className} />;
  return (
    <div data-slot="item-waiting" className={cn("flex min-w-0 flex-col gap-1", className)}>
      <WaitingButton first={first} more={more} />
      <WaitingDetail detail={detail} deletes={deletes} entityType={entityType} />
    </div>
  );
}

/**
 * The live signal for an item's line to its approval message (ANW-9): the
 * workspace's chat store already hears every chat message the reader may see
 * (the app chrome holds it all session), and a proposal's message is posted
 * on propose and re-marked on every decision. So the line re-reads when one of
 * this item's proposal messages moves, or when the feed rejoins, with no feed
 * or poll of its own.
 */

import { useMemo } from "react";

import type { ModuoRuntime } from "../../lib/runtime.types";
import { useChatStore } from "../chat/store/react";
import { useAnw } from "./use-anw";

/**
 * The same signal for every proposal in the workspace (ANW-10's dashed
 * blocks): a proposed new event's message has no item, so any proposal
 * message moving re-reads.
 */
export function useAnyProposalWatch(
  runtime: ModuoRuntime | null,
  userId: string | null,
  workspaceId: string | null,
): ProposalWatch | undefined {
  const { enabled } = useAnw();
  const store = useChatStore(runtime?.chat ? runtime : null, userId, workspaceId, enabled);
  return useMemo(() => {
    if (!store) return undefined;
    return (onChange: () => void) =>
      store.onLiveMessage((row) => {
        if (!row || row.anwRefType === "proposal") onChange();
      });
  }, [store]);
}

/** Calls `onChange` when the item's proposals may have moved; returns the stop. */
export type ProposalWatch = (onChange: () => void) => () => void;

export function useProposalWatch(
  runtime: ModuoRuntime | null,
  userId: string | null,
  workspaceId: string | null,
  entityType: string,
  entityId: string,
): ProposalWatch | undefined {
  const { enabled } = useAnw();
  // Held only while ANW is on: the same store the chrome holds, so no second feed.
  // A runtime without the chat port (a narrow fake) has no feed: the line reads once.
  const store = useChatStore(runtime?.chat ? runtime : null, userId, workspaceId, enabled);
  return useMemo(() => {
    if (!store) return undefined;
    return (onChange: () => void) =>
      store.onLiveMessage((row) => {
        if (
          !row ||
          (row.anwRefType === "proposal" &&
            row.topicType === entityType &&
            row.topicId === entityId)
        ) {
          onChange();
        }
      });
  }, [store, entityType, entityId]);
}

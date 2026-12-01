/**
 * The item line with its live signal (ANW-9) in one piece, so the task panel
 * loads both with ANW's chunk (`./lazy.tsx`) instead of the first load.
 */

import type { ComponentProps } from "react";

import type { ModuoRuntime } from "../../lib/runtime.types";
import { ItemWaitingLine } from "./item-waiting-line";
import { useProposalWatch } from "./use-proposal-watch";

export function WatchedItemWaitingLine({
  runtime,
  userId,
  watchWorkspaceId,
  ...line
}: Omit<ComponentProps<typeof ItemWaitingLine>, "runtime" | "watch"> & {
  runtime: ModuoRuntime | null;
  userId: string | null;
  /** The workspace whose chat feed carries the item's proposal messages. */
  watchWorkspaceId: string | null;
}) {
  const watch = useProposalWatch(runtime, userId, watchWorkspaceId, line.entityType, line.entityId);
  return <ItemWaitingLine {...line} runtime={runtime} watch={watch} />;
}

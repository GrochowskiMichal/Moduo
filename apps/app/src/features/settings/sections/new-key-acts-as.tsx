// Acts as in the New API key form (ANW-3; CREW-5, specs/anw-crew.md AC9, C15):
// Me or one of my agents, defaulting to the one I bound most recently.

import { useState } from "react";

import type { WorkspaceApiKey } from "../../../lib/runtime";
import type { DelegatedIdentity } from "../../../lib/runtime.types.anw";
import { ActsAsField } from "../../anw/acts-as-field";
import { type ActsAs, boundDiId, defaultActsAs, myAgents, useWorkspaceDis } from "../../anw/my-di";

/**
 * ANW-3, CREW-5 (AC9): the workspace's D.I.s (none while ANW is off, so
 * nothing changes there) and whom a new key acts as: me or one of my agents.
 * Until I pick, it's the agent I bound most recently (C15).
 */
export function useNewKeyActsAs(
  anw: Parameters<typeof useWorkspaceDis>[0],
  workspaceId: string | null,
  anwEnabled: boolean | undefined,
  userId: string | null | undefined,
  keys: readonly WorkspaceApiKey[] | null,
) {
  const dis = useWorkspaceDis(anw, workspaceId, anwEnabled === true);
  const agents = myAgents(dis, userId ?? null);
  // null until I pick: the default follows the reads.
  const [picked, setActsAs] = useState<ActsAs | null>(null);
  const actsAs = picked ?? defaultActsAs(agents, keys ?? [], userId ?? null);
  const diId = boundDiId(actsAs, agents);
  const actingName = (diId && agents.find((a) => a.id === diId)?.name) || "you";
  return { dis, agents, actsAs, setActsAs, diId, actingName };
}

/** Me on Acts as' Me row: my avatar and name from the member list. */
export function meRowOf(
  members: ReadonlyArray<{
    userId: string;
    displayName?: string | null;
    avatarUrl?: string | null;
  }>,
  userId: string | null | undefined,
) {
  if (!userId) return null;
  const mine = members.find((m) => m.userId === userId);
  return { id: userId, name: mine?.displayName?.trim() || "Me", avatarUrl: mine?.avatarUrl };
}

/** Acts as in the New API key form: Me or one of my agents, when one can take the binding. */
export function NewKeyActsAs({
  agents,
  me,
  value,
  onChange,
  disabled,
}: {
  agents: readonly DelegatedIdentity[];
  me: { id: string; name: string; avatarUrl?: string | null } | null;
  value: ActsAs;
  onChange: (next: ActsAs) => void;
  disabled: boolean;
}) {
  const agent = agents.find((a) => a.id === value);
  return (
    <ActsAsField
      agents={agents}
      me={me}
      meLine="Changes show as you"
      value={value}
      onChange={onChange}
      hint={
        agent
          ? `As ${agent.name}, everything it does reads “${agent.name}”. It never gets more than you can do.`
          : undefined
      }
      disabled={disabled}
    />
  );
}

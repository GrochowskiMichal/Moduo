/**
 * Acts as (ANW-3; CREW-5, specs/anw-crew.md AC9, C15): a new connection or key
 * acts as me or binds to one of my agents, active, in a workspace with ANW on.
 * Read through the runtime's ANW port for the given workspace, so it also
 * works outside the workspace provider (the OAuth consent screen). Anything
 * else reads as "no D.I.s", so ANW-off workspaces see no choice at all.
 */

import { DI_MANDATE_PRESETS } from "@contracts/vocabularies";
import { useEffect, useState } from "react";

import type { AnwRuntime, DelegatedIdentity, DiMandate } from "../../lib/runtime.types.anw";

type AnwReads = Pick<AnwRuntime, "isEnabled" | "listDis">;

/**
 * The workspace's live D.I.s, or none while ANW is off. `enabled` skips the
 * switch's read when the caller already knows it (true) or says it's off (false).
 */
export async function readWorkspaceDis(
  anw: AnwReads | null | undefined,
  workspaceId: string,
  enabled?: boolean,
): Promise<DelegatedIdentity[]> {
  if (!anw || enabled === false) return [];
  if (enabled !== true && !(await anw.isEnabled(workspaceId))) return [];
  return anw.listDis(workspaceId);
}

/** My live agents in the workspace (a paused one included), oldest first. */
export function myAgents(
  dis: readonly DelegatedIdentity[],
  userId: string | null,
): DelegatedIdentity[] {
  if (!userId) return [];
  return dis
    .filter((d) => d.principalId === userId && d.state !== "revoked")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Whether an agent can take a new binding: a paused one can't. */
export function canBind(agent: Pick<DelegatedIdentity, "state">): boolean {
  return agent.state === "active";
}

const NONE: DelegatedIdentity[] = [];

/**
 * The hook over `readWorkspaceDis`: none while it reads, when a read fails,
 * and for another workspace's answer.
 */
export function useWorkspaceDis(
  anw: AnwReads | null | undefined,
  workspaceId: string | null,
  enabled?: boolean,
): DelegatedIdentity[] {
  const [answer, setAnswer] = useState<{ key: string; dis: DelegatedIdentity[] } | null>(null);
  const key = `${workspaceId ?? ""}:${String(enabled)}`;
  const off = !anw || !workspaceId || enabled === false;

  useEffect(() => {
    if (!anw || !workspaceId || enabled === false) return;
    let live = true;
    readWorkspaceDis(anw, workspaceId, enabled).then(
      (dis) => {
        if (live) setAnswer({ key, dis });
      },
      () => {
        if (live) setAnswer({ key, dis: NONE });
      },
    );
    return () => {
      live = false;
    };
  }, [anw, workspaceId, enabled, key]);

  if (off) return NONE;
  return answer?.key === key ? answer.dis : NONE;
}

/** Who a new connection or key acts as: "me", or one of my agents' ids. */
export type ActsAs = "me" | (string & {});

/** A key as far as its binding goes. */
type BoundKey = { diId?: string | null; createdBy: string | null; createdAt: string };

/**
 * The default (C15): the agent I bound most recently (the newest of my keys
 * naming an agent that can still take a binding), else my first agent that
 * can, else me.
 */
export function defaultActsAs(
  agents: readonly DelegatedIdentity[],
  keys: readonly BoundKey[],
  userId: string | null,
): ActsAs {
  const bindable = agents.filter(canBind);
  if (bindable.length === 0) return "me";
  const ids = new Set(bindable.map((a) => a.id));
  const last = keys
    .filter((k) => k.createdBy === userId && k.diId && ids.has(k.diId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return last?.diId ?? bindable[0]!.id;
}

/** A create's `diId` argument: present only when bound, so an unbound create sends none. */
export function diIdArg(diId: string | null): { diId?: string } {
  return diId ? { diId } : {};
}

/** The `p_di_id` a create sends: the picked agent's id when it's mine and can take it, else none. */
export function boundDiId(actsAs: ActsAs, agents: readonly DelegatedIdentity[]): string | null {
  if (actsAs === "me") return null;
  return agents.some((a) => a.id === actsAs && canBind(a)) ? actsAs : null;
}

const PRESET_LABELS = { builder: "Builder", assistant: "Assistant", observer: "Observer" } as const;

/** The preset an agent's mandate matches (AC13), or "Custom". */
export function presetLabel(mandate: DiMandate): string {
  for (const [id, preset] of Object.entries(DI_MANDATE_PRESETS)) {
    const same = Object.entries(preset).every(
      ([module, level]) => mandate[module as keyof DiMandate] === level,
    );
    if (same) return PRESET_LABELS[id as keyof typeof PRESET_LABELS];
  }
  return "Custom";
}

/** An agent's line in a picker: "Paused" when it is, its role when it has one, then its preset. */
export function agentLine(agent: DelegatedIdentity): string {
  return [
    agent.state === "paused" ? "Paused" : null,
    agent.role?.trim() || null,
    presetLabel(agent.mandate),
  ]
    .filter(Boolean)
    .join(" · ");
}

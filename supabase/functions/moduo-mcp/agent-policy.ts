/**
 * AO-S5 (specs/auth-onboarding.md AC19, AC21): a workspace's agent policy as
 * the connector reads it. Off pauses every key and connection there (a 403 in
 * the owner's terms: signing in again wouldn't help); View only keeps every
 * write tool off (registry.ts `toolAllowed`). The database caps every call by
 * the same policy (`module_api_key_scope`), so what the connector can't read
 * it leaves to the database.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { type AgentPolicy, normalizeAgentPolicy } from "../_shared/contracts/vocabularies.ts";

/**
 * A workspace's agent policy; undefined when it can't be read (no answer, or
 * no value: the column is NOT NULL, so that is a read that didn't carry it).
 * A value outside the vocabulary reads as Off.
 */
export async function agentPolicyOf(admin: SupabaseClient, workspaceId: string): Promise<AgentPolicy | undefined> {
  const { data, error } = await admin.from("workspaces").select("agent_policy").eq("id", workspaceId).maybeSingle();
  const raw = error || !data ? null : (data as { agent_policy?: unknown }).agent_policy;
  return raw === undefined || raw === null ? undefined : normalizeAgentPolicy(raw);
}

/** The refusal while a workspace's owner has turned agents off (K6: paused, not removed). */
export function agentsOff(workspaceName?: string): string {
  return workspaceName
    ? `The owner has turned agents off in "${workspaceName}", so this connection is paused there. It works again when they allow agents.`
    : "The owner has turned agents off in this workspace, so this key is paused. It works again when they allow agents.";
}

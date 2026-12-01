// Agent access in Settings (AO-12): my app connections by workspace (AO-S4's
// calls) and a workspace's agent policy with its connections (AO-S5's). The
// RPCs aren't in the generated types until their migrations reach prod, so
// they go through `untypedDb`; a server without them answers PGRST202 (an RPC)
// or 42703 (the column), and the reads say so instead of failing.

import { type AgentPolicy, normalizeAgentPolicy } from "@contracts/vocabularies";

import { type Db, DbError, untypedDb } from "./runtime.db";
import type {
  AgentAccessRuntime,
  MyConnection,
  MyConnectionWorkspace,
  WorkspaceAgentConnection,
} from "./runtime.types.agent-access";
import { supabaseClient } from "./runtime.web.client";

type Row = Record<string, unknown>;

const MISSING_RPC = "PGRST202";
const MISSING_COLUMN = "42703";
const CONNECTIONS_MISSING = "Connections by workspace aren't available on this server yet.";
const POLICY_MISSING = "Agent settings for a workspace aren't available on this server yet.";

/** Withdrawing a grant waits at most this long: a slow Auth never keeps an ended row on screen. */
export const GRANT_WITHDRAW_CAP_MS = 4_000;

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const scopes = (value: unknown): Record<string, string> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, string>)
    : {};
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((r): r is Row => !!r && typeof r === "object") : [];

function toWorkspace(row: Row): MyConnectionWorkspace | null {
  const keyId = text(row.key_id);
  const workspaceId = text(row.workspace_id);
  if (!keyId || !workspaceId) return null;
  return {
    keyId,
    workspaceId,
    workspaceName: text(row.workspace_name) ?? "A workspace",
    scopes: scopes(row.scopes),
    diId: text(row.di_id),
    createdAt: text(row.created_at) ?? "",
    lastUsedAt: text(row.last_used_at),
  };
}

function toConnection(row: Row): MyConnection | null {
  const connectionId = text(row.connection_id);
  if (!connectionId) return null;
  return {
    connectionId,
    name: text(row.name) ?? "An app",
    clientId: text(row.client_id),
    clientDomain: text(row.client_domain),
    clientScheme: text(row.client_scheme),
    expiresAt: text(row.expires_at),
    includePrivateChat: row.include_private_chat === true,
    createdAt: text(row.created_at) ?? "",
    lastUsedAt: text(row.last_used_at),
    workspaces: rows(row.workspaces)
      .map(toWorkspace)
      .filter((w): w is MyConnectionWorkspace => w !== null),
  };
}

function toAgentConnection(row: Row): WorkspaceAgentConnection | null {
  const keyId = text(row.key_id);
  if (!keyId) return null;
  const by = (row.connected_by ?? {}) as Row;
  return {
    keyId,
    connectionId: text(row.connection_id) ?? keyId,
    name: text(row.name) ?? "An app",
    clientDomain: text(row.client_domain),
    clientScheme: text(row.client_scheme),
    connectedBy: { id: text(by.id) ?? "", name: text(by.name) },
    scopes: scopes(row.scopes),
    effective: scopes(row.effective),
    createdAt: text(row.created_at) ?? "",
    lastUsedAt: text(row.last_used_at),
    expiresAt: text(row.expires_at),
  };
}

const count = (value: unknown): number => (typeof value === "number" ? value : 0);

export function createAgentAccess(
  client: Db,
  deps: {
    /** Withdraw my own sign-in grant for an app (Supabase Auth's OAuth server). */
    revokeGrant: (clientId: string) => Promise<unknown>;
    capMs?: number;
  },
): AgentAccessRuntime {
  const db = untypedDb(client);

  /** `missing` is what to say when this server doesn't have the call yet. */
  async function rpc(fn: string, args: Row, missing = CONNECTIONS_MISSING): Promise<unknown> {
    const { data, error } = await db.rpc(fn, args);
    if (error) {
      if (error.code === MISSING_RPC) throw new Error(missing);
      throw new DbError(error);
    }
    return data;
  }

  /** Best effort, capped: the rows are what the connector checks, so access ended already. */
  async function withdrawGrant(clientId: string | null) {
    if (!clientId) return;
    // Through a promise, so even a call that throws at once stays best effort.
    const grant = Promise.resolve()
      .then(() => deps.revokeGrant(clientId))
      .catch((err: unknown) => console.warn("[agent-access] revokeGrant", err));
    await Promise.race([
      grant,
      new Promise((resolve) => setTimeout(resolve, deps.capMs ?? GRANT_WITHDRAW_CAP_MS)),
    ]);
  }

  return {
    async myConnections() {
      const { data, error } = await db.rpc("workspace_api_keys_my_connections", {});
      if (error) {
        if (error.code === MISSING_RPC) return null;
        throw new DbError(error);
      }
      return rows(data)
        .map(toConnection)
        .filter((c): c is MyConnection => c !== null);
    },

    async setConnectionWorkspace({ connectionId, workspaceId, scopes: next, diId }) {
      const row = (await rpc("workspace_api_keys_connection_set_workspace", {
        p_connection_id: connectionId,
        p_workspace_id: workspaceId,
        p_scopes: next,
        // Sent only when bound: PostgREST matches the exact argument set.
        ...(diId ? { p_di_id: diId } : {}),
      })) as Row | null;
      return {
        keyId: text(row?.id) ?? "",
        workspaceId: text(row?.workspace_id) ?? workspaceId,
        scopes: scopes(row?.scopes ?? next),
        added: row?.added === true,
      };
    },

    async removeConnectionWorkspace({ connectionId, workspaceId, clientId }) {
      const row = (await rpc("workspace_api_keys_connection_remove", {
        p_connection_id: connectionId,
        p_workspace_id: workspaceId,
      })) as Row | null;
      const remaining = count(row?.remaining);
      // The last workspace gone ends the connection: drop the sign-in too, as Disconnect does.
      if (remaining === 0) await withdrawGrant(clientId);
      return { remaining };
    },

    async disconnect({ connectionId, clientId }) {
      const ended = count(
        await rpc("workspace_api_keys_disconnect", { p_connection_id: connectionId }),
      );
      await withdrawGrant(clientId);
      return ended;
    },

    async workspacePolicies(workspaceIds) {
      const allowed = Object.fromEntries(
        workspaceIds.map((id) => [id, "allowed" as AgentPolicy]),
      ) as Record<string, AgentPolicy>;
      if (workspaceIds.length === 0) return allowed;
      const { data, error } = await db
        .from("workspaces")
        .select("id, agent_policy")
        .in("id", [...workspaceIds]);
      if (error) {
        // Before AO-S5's column every workspace allows agents, as the default does.
        if (error.code === MISSING_COLUMN) return allowed;
        throw new DbError(error);
      }
      for (const row of rows(data)) {
        const id = text(row.id);
        if (id) allowed[id] = normalizeAgentPolicy(row.agent_policy);
      }
      return allowed;
    },

    async setWorkspacePolicy(workspaceId, policy) {
      const row = (await rpc(
        "workspace_agent_policy_set",
        { p_workspace_id: workspaceId, p_policy: policy },
        POLICY_MISSING,
      )) as Row | null;
      return normalizeAgentPolicy(row?.agent_policy ?? policy);
    },

    async workspaceConnections(workspaceId) {
      const { data, error } = await db.rpc("workspace_agent_connections", {
        p_workspace_id: workspaceId,
      });
      if (error) {
        if (error.code === MISSING_RPC) return null;
        throw new DbError(error);
      }
      return rows(data)
        .map(toAgentConnection)
        .filter((c): c is WorkspaceAgentConnection => c !== null);
    },

    async removeWorkspaceConnection(workspaceId, keyId) {
      const row = (await rpc(
        "workspace_agent_connection_remove",
        { p_workspace_id: workspaceId, p_key_id: keyId },
        POLICY_MISSING,
      )) as Row | null;
      // Not the owner's grant to withdraw: the person may still use the app elsewhere.
      return { remaining: count(row?.remaining) };
    },
  };
}

export const webAgentAccess: AgentAccessRuntime = createAgentAccess(supabaseClient, {
  revokeGrant: (clientId) => supabaseClient.auth.oauth.revokeGrant({ clientId }),
});

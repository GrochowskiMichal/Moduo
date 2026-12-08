/**
 * The runtime port's agent access (AO-12, implemented in
 * runtime.web.agent-access.ts): a person's own app connections across their
 * workspaces (AO-S4, Settings → Connected apps) and a workspace's agent
 * policy with its connections (AO-S5, K6). Kept apart from `workspace` so the
 * consent screen's calls (AO-11) and these don't share a file.
 */

import type { AgentPolicy } from "@contracts/vocabularies";

export type { AgentPolicy } from "@contracts/vocabularies";

/** One workspace an app connection of mine reaches: its own key row and levels. */
export type MyConnectionWorkspace = {
  keyId: string;
  workspaceId: string;
  workspaceName: string;
  /** Module → none | view | edit, as I gave them (the connector also caps them). */
  scopes: Record<string, string>;
  diId: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

/** One of my app connections (one sign-in), with every workspace it reaches. */
export type MyConnection = {
  connectionId: string;
  name: string;
  /** The app's OAuth client: withdrawing its grant stops a silent refresh. */
  clientId: string | null;
  clientDomain: string | null;
  clientScheme: string | null;
  /** The connection's expiry (every workspace shares it); null = never. */
  expiresAt: string | null;
  includePrivateChat: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  workspaces: MyConnectionWorkspace[];
};

/** A live app connection in one workspace, as its owners and admins see it (K6). */
export type WorkspaceAgentConnection = {
  keyId: string;
  connectionId: string;
  name: string;
  clientDomain: string | null;
  clientScheme: string | null;
  connectedBy: { id: string; name: string | null };
  /** The levels the person gave it here. */
  scopes: Record<string, string>;
  /** What the connector uses now: capped by the person, their D.I. and the policy. */
  effective: Record<string, string>;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
};

export type AgentAccessRuntime = {
  /** My connections, newest use first. Null when this server has no connections by workspace yet. */
  myConnections(): Promise<MyConnection[] | null>;
  /** Add one of my workspaces to my connection, or change its levels there (the whole map). */
  setConnectionWorkspace(input: {
    connectionId: string;
    workspaceId: string;
    scopes: Record<string, string>;
    /** Bind the row to my D.I. there; sent only when set. */
    diId?: string | null;
  }): Promise<{
    keyId: string;
    workspaceId: string;
    scopes: Record<string, string>;
    added: boolean;
  }>;
  /**
   * Take one workspace off my connection. When none is left the connection
   * has ended, and my sign-in grant for the app is withdrawn too.
   */
  removeConnectionWorkspace(input: {
    connectionId: string;
    workspaceId: string;
    clientId: string | null;
  }): Promise<{ remaining: number }>;
  /** End my whole connection in every workspace, then withdraw my grant for the app. */
  disconnect(input: { connectionId: string; clientId: string | null }): Promise<number>;
  /** Each workspace's agent policy (members can read it); `allowed` before the column exists. */
  workspacePolicies(workspaceIds: readonly string[]): Promise<Record<string, AgentPolicy>>;
  /** Owners and admins: set the workspace's policy. Resolves to the stored policy. */
  setWorkspacePolicy(workspaceId: string, policy: AgentPolicy): Promise<AgentPolicy>;
  /** Owners and admins: the workspace's live app connections. Null when this server has none yet. */
  workspaceConnections(workspaceId: string): Promise<WorkspaceAgentConnection[] | null>;
  /** Owners and admins: end one connection's access to this workspace only. */
  removeWorkspaceConnection(workspaceId: string, keyId: string): Promise<{ remaining: number }>;
};

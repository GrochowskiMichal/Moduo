/** The runtime port's workspace (implemented in runtime.web.workspace.ts). */

import type { SystemRoleKey } from "@contracts/vocabularies";

/** Who sent the invite and where it leads; the context card's two lines. */
export type InviteNames = { workspaceName: string; inviterName: string | null };

/**
 * An invite as the join page may show it before accepting (AO-S2). `expired`
 * covers withdrawn too (Moduo doesn't say which). `unavailable` is the app's
 * own: the read failed or answered something unexpected, and the page shows
 * I1 without the context card, never a blank (AO-7). Parsed by
 * `parseInvitePreview` (features/workspaces/invite-join.ts).
 */
export type InvitePreview =
  | (InviteNames & {
      state: "valid";
      /** The invited address, for I1's filled-in field. */
      email: string;
      roleName: string;
      /** The system role, or null for a custom one (then `roleName` names it). */
      roleKey: SystemRoleKey | null;
    })
  | (InviteNames & { state: "other_address"; maskedEmail: string })
  | (InviteNames & { state: "used" | "expired" })
  | { state: "not_found" | "rate_limited" | "unavailable" };

/**
 * A workspace-scoped API key for the Moduo MCP connector
 * (docs/moduo-mcp-connector.md). The secret is returned exactly once from
 * `createApiKey` and never readable again — only the prefix is stored in
 * clear. `scopes` maps module → "none" | "view" | "edit" (admin is never
 * key-grantable). The key acts as `createdBy` and never gets more than that
 * person can do (PERM-0).
 */
export type WorkspaceApiKey = {
  id: string;
  workspaceId: string;
  name: string;
  /** The secret's visible start; null for a connected app (MCPO-4), which has no secret. */
  keyPrefix: string | null;
  scopes: Record<string, string>;
  /** The person the key acts as. Null for keys from before creators were recorded (they can't connect). */
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  /** When the key stops working; null = never. An expired key stays listed until revoked. */
  expiresAt: string | null;
  /** Chat (CV-21): the key also reads the private channels its creator is in. Off by default. */
  includePrivateChat: boolean;
  /** MCPO-3: a connected app (signed in with OAuth) instead of a pasted key; null for a key. */
  oauthClientId: string | null;
  /** The host the app's sign-in returns to ("claude.ai"); null for a key. */
  oauthClientDomain: string | null;
  /** That address's scheme ("https", or an app's own); null for a key or a connection made before it was stored. */
  oauthClientScheme: string | null;
  /**
   * ANW-3: the D.I. the key acts as ("Acts as D.I. Mike"); null when it acts
   * as its creator, or on a backend without the column yet.
   */
  diId?: string | null;
  /**
   * AO-S4: the connection this row belongs to (one row per workspace it
   * reaches). Null for a backend without the column; a key has its own.
   */
  connectionId?: string | null;
};

/**
 * What the consent screen (/oauth/consent, MCPO-4) knows about an app's
 * sign-in. `heldRedirect` is set when Supabase Auth approved the sign-in by
 * itself (the person approved this app before): the code is already in it,
 * so the page follows it only after the person's own Approve.
 */
export type OAuthConsentRequest = {
  authorizationId: string;
  clientId: string;
  /** The app's registered name; null when it gave none. */
  appName: string | null;
  /** The host the sign-in returns to; null when unreadable. */
  clientDomain: string | null;
  /** Its scheme ("https", "http" for localhost, or an app's own like "cursor"). */
  clientScheme: string | null;
  /** The redirect as Supabase Auth answers it, for the page's own reading of the host (MOD-576). */
  redirectUri: string | null;
  /** The person's live connection to this app (a reconnect), in whichever workspace. */
  connection: {
    id: string;
    /** AO-S4: the connection every workspace row shares; null before AO-S4's migration. */
    connectionId: string | null;
    workspaceId: string;
    name: string;
    scopes: Record<string, string>;
    expiresAt: string | null;
    includePrivateChat: boolean;
    /** AO-S4: every workspace it reaches, with its levels there (the reconnect pre-fill). */
    workspaces: OAuthConnectionWorkspace[];
  } | null;
  /** Workspaces the person manages keys in that are at the 20 cap. */
  fullWorkspaceIds: string[];
  /**
   * The person's other live connections to the same app (same name, scheme
   * and domain, another registration: Claude registers anew on every
   * Connect), most recently used first. Empty before the migration that
   * answers it.
   */
  others: OAuthOtherConnection[];
  heldRedirect: string | null;
};

/** A connection's row in one workspace: what it holds there. */
export type OAuthConnectionWorkspace = {
  workspaceId: string;
  scopes: Record<string, string>;
  diId: string | null;
};

/** One of the person's other connections to the app being approved, offered for replacing. */
export type OAuthOtherConnection = {
  id: string;
  /** AO-S4: its connection; null before AO-S4's migration. */
  connectionId: string | null;
  /** Its most recently used workspace row's workspace. */
  workspaceId: string;
  /** AO-S4: every workspace it reaches (just `workspaceId` before the migration). */
  workspaceIds: string[];
  /**
   * Its levels in each workspace, read from the person's own connections, so
   * replacing it can restate a workspace where agents are paused (AO-11).
   * Empty when that read fails.
   */
  workspaces: OAuthConnectionWorkspace[];
  /** Its expiry and private channels, read with its levels; absent when they weren't. */
  expiresAt?: string | null;
  includePrivateChat?: boolean;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** Used in the last two minutes: it may be the one in use now, so it isn't replaced by default. */
  recentlyUsed: boolean;
};

export type WorkspaceRuntime = {
  getProfile(userId: string): Promise<{
    data: { plan_tier?: string; display_name?: string; avatar_url?: string | null } | null;
    error: any;
  }>;
  list(): Promise<any[]>;
  create(name: string): Promise<any>;
  rename(workspaceId: string, name: string): Promise<any>;
  /** Owner-only. `icon` and `logoUrl` are alternatives — one of them is null. */
  updateBranding(
    workspaceId: string,
    branding: { icon: string | null; logoUrl: string | null },
  ): Promise<any>;
  /**
   * Owner-only (TV-D8): change the workspace's task key (2–5 letters, A–Z),
   * the prefix of every handle (`MOD-142`). The old key stays an alias.
   */
  setTaskKey(
    workspaceId: string,
    key: string,
  ): Promise<{ taskKey: string; taskKeyAliases: string[] }>;
  leave(workspaceId: string): Promise<void>;
  softDelete(workspaceId: string): Promise<void>;
  issueInvite(
    workspaceId: string,
    email: string,
    role: string,
    modulePermissions?: { notes?: string; tasks?: string },
    /** PERM-1: the workspace role to join with (wins over `role`). */
    roleId?: string | null,
    sharePayload?: {
      existing?: string;
      resources?: { type: string; id: string; level: string }[];
    },
  ): Promise<any>;
  joinInvite(token: string): Promise<any>;
  /**
   * An invite's workspace, inviter, role and state before accepting, signed in
   * or not (AO-S2). Never throws: a failed read is `{ state: "unavailable" }`.
   */
  previewInvite(token: string): Promise<InvitePreview>;
  listMembers(workspaceId: string): Promise<any[]>;
  listInvites(workspaceId: string): Promise<any[]>;
  updateInvite(
    inviteId: string,
    role: string,
    modulePermissions?: { notes?: string; tasks?: string },
    roleId?: string | null,
  ): Promise<void>;
  revokeInvite(inviteId: string): Promise<void>;
  updateMemberPermissions(
    memberId: string,
    role: string,
    modulePermissions?: { notes?: string; tasks?: string },
  ): Promise<void>;
  /**
   * Remove another member from the workspace (owner/admin only, never an
   * owner or yourself — use `leave` for self-exit). Routes through the
   * `workspace_op_remove_member` SECURITY DEFINER RPC because the base
   * `workspace_members` write-RLS is own-row. DF-24.
   */
  removeMember(memberId: string): Promise<void>;
  /** PERM-1: the workspace's roles (system + custom), readable by members. */
  listRoles(workspaceId: string): Promise<any[]>;
  /** Create (`roleId` null) or update a role. Server enforces every rule. */
  upsertRole(input: {
    workspaceId: string;
    roleId: string | null;
    name: string;
    description: string;
    permissions: string[];
    readOnly: boolean;
    expectedUpdatedAt: string | null;
  }): Promise<any>;
  /** Delete a custom role, moving its people + pending invites to `reassignTo`. */
  deleteRole(roleId: string, reassignTo: string): Promise<void>;
  /** Set a member's role and personal exceptions in one step. */
  setMemberAccess(
    memberId: string,
    roleId: string,
    overrides: Record<string, boolean>,
  ): Promise<any>;
  /**
   * Hand workspace ownership to another member (owner-only): promotes them to
   * owner, demotes the caller to admin. SECURITY DEFINER RPC. Needed by the
   * account-deletion flow — an owner must hand off before deleting.
   */
  transferOwnership(memberId: string): Promise<void>;
  /**
   * AO-S1's `billing_plan_state`: the signed-in person's trial state and the
   * workspace's seats, unparsed (`features/billing/plan-state.ts` parses it).
   */
  planState(workspaceId: string): Promise<unknown>;
  /** Shareable `/join?invite=<token>` accept link (web origin, tauri-safe). */
  inviteUrl(token: string): string;
  listNotifications(): Promise<any[]>;
  markNotificationRead(notificationId: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
  /** Live (unrevoked) MCP connector keys. Needs ws.api_keys (RLS-enforced). */
  listApiKeys(workspaceId: string): Promise<WorkspaceApiKey[]>;
  /** Create a key; the returned `secret` is shown once and never again. */
  createApiKey(input: {
    workspaceId: string;
    name: string;
    scopes: Record<string, string>;
    /** Days until the key expires; omitted or null = never. */
    expiresInDays?: number | null;
    /** ANW-3: bind it to my D.I.; sent as `p_di_id` only when set. */
    diId?: string | null;
  }): Promise<WorkspaceApiKey & { secret: string }>;
  /**
   * Change a live key's per-module scopes without rotating its secret;
   * resolves to the key's scopes after the change. Merges: modules missing
   * from `scopes` keep their level. Only the key's creator can raise a level.
   */
  setApiKeyScopes(keyId: string, scopes: Record<string, string>): Promise<Record<string, string>>;
  /**
   * Chat (CV-21): "Include private channels I'm in". Only the key's creator
   * turns it on; any key manager turns it off. Resolves to the new value.
   */
  setApiKeyPrivateChat(keyId: string, on: boolean): Promise<boolean>;
  /** Chat (CV-21): your own live keys that read chat here (Settings' reply switches). */
  listMyChatKeys(workspaceId: string): Promise<Array<{ id: string; name: string }>>;
  revokeApiKey(keyId: string): Promise<void>;
  /** Rename a key or connection (its trail name). Only the person it acts as. Resolves to the stored name. */
  renameApiKey(keyId: string, name: string): Promise<string>;
  /**
   * Disconnect a connected app. The caller's own ends the whole connection in
   * every workspace (AO-S4) and withdraws their grant so the app can't refresh
   * silently (best effort); someone else's revokes only this row.
   */
  disconnectApp(
    key: Pick<WorkspaceApiKey, "id" | "oauthClientId" | "createdBy" | "connectionId">,
  ): Promise<void>;
  /**
   * Read an app's sign-in for the consent screen (this binds it to the
   * signed-in person). Null when it is unknown, used up or expired.
   */
  readOAuthRequest(authorizationId: string): Promise<OAuthConsentRequest | null>;
  /**
   * The consent screen's Allow, before Supabase's (AO-11 on AO-S4's
   * workspace_api_keys_connect_oauth_grant): one connection covering exactly
   * these workspaces, each at its levels; any workspace it reached before and
   * isn't listed ends.
   */
  connectOAuthApp(input: {
    authorizationId: string;
    workspaces: Array<{
      workspaceId: string;
      scopes: Record<string, string>;
      /** ANW-3: bind this workspace's row to my D.I. there; sent only when set. */
      diId?: string | null;
    }>;
    expiresInDays: number | null;
    includePrivateChat: boolean;
    /** The person's other connections to the same app to end with this approve. */
    replaceIds?: string[];
  }): Promise<{
    connectionId: string;
    created: boolean;
    workspaces: Array<{ id: string; workspaceId: string; added: boolean }>;
    removed: Array<{ id: string; workspaceId: string }>;
    replaced: string[];
  }>;
  /** Supabase's approve; resolves to the URL that returns to the app with its code. */
  approveOAuthRequest(authorizationId: string): Promise<string>;
  /** Supabase's deny; resolves to the URL that tells the app no. */
  denyOAuthRequest(authorizationId: string): Promise<string>;
  /** The Moduo MCP connector URL agents connect to (same on web + desktop). */
  getMcpEndpoint(): string;
};

// AO-12 · what Settings' agent calls send and how their answers map
// (runtime.web.agent-access.ts), against a fake Supabase client.

import { describe, expect, it, rs } from "@rstest/core";

import { createAgentAccess } from "./runtime.web.agent-access";

type Answer = { data: unknown; error: { code?: string; message?: string } | null };

const missingFn: Answer = { data: null, error: { code: "PGRST202", message: "missing" } };

function fake(opts: { rpc?: Record<string, Answer>; workspaces?: Answer } = {}) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const tableCalls: string[][] = [];
  const revokeGrant = rs.fn(async () => ({}));
  const client = {
    from(table: string) {
      const answer = opts.workspaces ?? { data: [], error: null };
      const query = Promise.resolve(answer) as Promise<unknown> & Record<string, unknown>;
      query.select = (cols: string) => {
        tableCalls.push([table, cols]);
        return query;
      };
      query.in = (_col: string, ids: string[]) => {
        tableCalls.push(["in", ...ids]);
        return query;
      };
      return query;
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      calls.push([fn, args]);
      return opts.rpc?.[fn] ?? { data: null, error: { message: `unexpected ${fn}` } };
    },
  };
  const api = createAgentAccess(client as never, { revokeGrant, capMs: 5 });
  return { api, calls, tableCalls, revokeGrant };
}

describe("my connections (AC24)", () => {
  it("maps each connection with the workspaces it reaches", async () => {
    const { api } = fake({
      rpc: {
        workspace_api_keys_my_connections: {
          data: [
            {
              connection_id: "c1",
              name: "Claude",
              client_id: "app-1",
              client_domain: "claude.ai",
              client_scheme: "https",
              expires_at: null,
              include_private_chat: false,
              created_at: "2026-12-01T10:00:00Z",
              last_used_at: null,
              workspaces: [
                {
                  key_id: "k1",
                  workspace_id: "w1",
                  workspace_name: "Becker Studio",
                  scopes: { tasks: "edit" },
                  di_id: null,
                  created_at: "2026-12-01T10:00:00Z",
                  last_used_at: null,
                },
                { workspace_id: "broken" },
              ],
            },
          ],
          error: null,
        },
      },
    });
    const list = await api.myConnections();
    expect(list).toEqual([
      {
        connectionId: "c1",
        name: "Claude",
        clientId: "app-1",
        clientDomain: "claude.ai",
        clientScheme: "https",
        expiresAt: null,
        includePrivateChat: false,
        createdAt: "2026-12-01T10:00:00Z",
        lastUsedAt: null,
        workspaces: [
          {
            keyId: "k1",
            workspaceId: "w1",
            workspaceName: "Becker Studio",
            scopes: { tasks: "edit" },
            diId: null,
            createdAt: "2026-12-01T10:00:00Z",
            lastUsedAt: null,
          },
        ],
      },
    ]);
  });

  it("answers null on a server without connections by workspace", async () => {
    const { api } = fake({ rpc: { workspace_api_keys_my_connections: missingFn } });
    expect(await api.myConnections()).toBeNull();
  });

  it("adding a workspace sends the whole map, and p_di_id only when bound", async () => {
    const { api, calls } = fake({
      rpc: {
        workspace_api_keys_connection_set_workspace: {
          data: { id: "k2", workspace_id: "w2", scopes: { tasks: "view" }, added: true },
          error: null,
        },
      },
    });
    const out = await api.setConnectionWorkspace({
      connectionId: "c1",
      workspaceId: "w2",
      scopes: { tasks: "view", notes: "none" },
    });
    expect(calls[0]).toEqual([
      "workspace_api_keys_connection_set_workspace",
      { p_connection_id: "c1", p_workspace_id: "w2", p_scopes: { tasks: "view", notes: "none" } },
    ]);
    expect(out).toEqual({ keyId: "k2", workspaceId: "w2", scopes: { tasks: "view" }, added: true });
    await api.setConnectionWorkspace({
      connectionId: "c1",
      workspaceId: "w2",
      scopes: {},
      diId: "di-1",
    });
    expect(calls[1]?.[1]).toMatchObject({ p_di_id: "di-1" });
  });

  it("removing the last workspace withdraws the app's grant; removing one of two doesn't", async () => {
    const one = fake({
      rpc: {
        workspace_api_keys_connection_remove: {
          data: { id: "k1", workspace_id: "w1", remaining: 1 },
          error: null,
        },
      },
    });
    expect(
      await one.api.removeConnectionWorkspace({
        connectionId: "c1",
        workspaceId: "w1",
        clientId: "app-1",
      }),
    ).toEqual({ remaining: 1 });
    expect(one.revokeGrant).not.toHaveBeenCalled();

    const last = fake({
      rpc: {
        workspace_api_keys_connection_remove: {
          data: { id: "k1", workspace_id: "w1", remaining: 0 },
          error: null,
        },
      },
    });
    await last.api.removeConnectionWorkspace({
      connectionId: "c1",
      workspaceId: "w1",
      clientId: "app-1",
    });
    expect(last.revokeGrant).toHaveBeenCalledWith("app-1");
  });

  it("disconnect ends the connection everywhere, then withdraws the grant", async () => {
    const { api, calls, revokeGrant } = fake({
      rpc: { workspace_api_keys_disconnect: { data: 2, error: null } },
    });
    expect(await api.disconnect({ connectionId: "c1", clientId: "app-1" })).toBe(2);
    expect(calls).toEqual([["workspace_api_keys_disconnect", { p_connection_id: "c1" }]]);
    expect(revokeGrant).toHaveBeenCalledWith("app-1");
  });

  it("a grant that never answers doesn't hold the disconnect", async () => {
    const { api } = fake({ rpc: { workspace_api_keys_disconnect: { data: 1, error: null } } });
    const slow = createAgentAccess(
      {
        rpc: async () => ({ data: 1, error: null }),
      } as never,
      { revokeGrant: () => new Promise(() => {}), capMs: 5 },
    );
    expect(await slow.disconnect({ connectionId: "c1", clientId: "app-1" })).toBe(1);
    expect(await api.disconnect({ connectionId: "c1", clientId: null })).toBe(1);
  });
});

describe("the workspace's agent policy (AC21)", () => {
  it("reads each workspace's policy, unknown values as Off", async () => {
    const { api, tableCalls } = fake({
      workspaces: {
        data: [
          { id: "w1", agent_policy: "view_only" },
          { id: "w2", agent_policy: "weird" },
        ],
        error: null,
      },
    });
    expect(await api.workspacePolicies(["w1", "w2", "w3"])).toEqual({
      w1: "view_only",
      w2: "off",
      w3: "allowed",
    });
    expect(tableCalls[0]).toEqual(["workspaces", "id, agent_policy"]);
  });

  it("reads Allowed everywhere before the column exists", async () => {
    const { api } = fake({ workspaces: { data: null, error: { code: "42703", message: "no" } } });
    expect(await api.workspacePolicies(["w1"])).toEqual({ w1: "allowed" });
  });

  it("sets the policy and lists and removes the workspace's connections", async () => {
    const { api, calls, revokeGrant } = fake({
      rpc: {
        workspace_agent_policy_set: {
          data: { workspace_id: "w1", agent_policy: "off", previous: "allowed" },
          error: null,
        },
        workspace_agent_connections: {
          data: [
            {
              key_id: "k9",
              connection_id: "c9",
              name: "Claude",
              client_domain: "claude.ai",
              client_scheme: "https",
              connected_by: { id: "u-anna", name: "Anna Kowal" },
              scopes: { tasks: "edit" },
              effective: { tasks: "none" },
              created_at: "2026-12-01T10:00:00Z",
              last_used_at: null,
              expires_at: null,
            },
          ],
          error: null,
        },
        workspace_agent_connection_remove: {
          data: { id: "k9", workspace_id: "w1", connection_id: "c9", remaining: 1 },
          error: null,
        },
      },
    });
    expect(await api.setWorkspacePolicy("w1", "off")).toBe("off");
    const list = await api.workspaceConnections("w1");
    expect(list?.[0]).toMatchObject({
      keyId: "k9",
      connectedBy: { id: "u-anna", name: "Anna Kowal" },
      effective: { tasks: "none" },
    });
    expect(await api.removeWorkspaceConnection("w1", "k9")).toEqual({ remaining: 1 });
    expect(calls.map(([fn, args]) => [fn, args])).toEqual([
      ["workspace_agent_policy_set", { p_workspace_id: "w1", p_policy: "off" }],
      ["workspace_agent_connections", { p_workspace_id: "w1" }],
      ["workspace_agent_connection_remove", { p_workspace_id: "w1", p_key_id: "k9" }],
    ]);
    // The person's grant isn't the owner's to withdraw.
    expect(revokeGrant).not.toHaveBeenCalled();
  });

  it("a refusal keeps the server's words", async () => {
    const { api } = fake({
      rpc: {
        workspace_agent_policy_set: {
          data: null,
          error: {
            code: "42501",
            message: "Only owners and admins can change agents in this workspace.",
          },
        },
      },
    });
    await expect(api.setWorkspacePolicy("w1", "off")).rejects.toThrow(
      "Only owners and admins can change agents in this workspace.",
    );
  });

  it("answers null for the list on a server without it", async () => {
    const { api } = fake({ rpc: { workspace_agent_connections: missingFn } });
    expect(await api.workspaceConnections("w1")).toBeNull();
  });
});

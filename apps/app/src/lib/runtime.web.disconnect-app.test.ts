// AO-12 · API keys' Disconnect (runtime.web.workspace.ts disconnectApp): my own
// connection ends in every workspace through AO-S4's call, then my grant for
// the app is withdrawn; someone else's revokes only its row and keeps their grant.

import { beforeEach, describe, expect, it, rs } from "@rstest/core";

const recorded = rs.hoisted(() => ({
  rpcs: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  grants: [] as unknown[],
  user: "00000000-0000-4000-8000-0000000000a1",
}));

rs.mock("@supabase/supabase-js", () => {
  const noop = () => ({ data: { subscription: { unsubscribe() {} } } });
  const auth = {
    onAuthStateChange: noop,
    getUser: async () => ({ data: { user: { id: recorded.user } }, error: null }),
    oauth: {
      revokeGrant: async (arg: unknown) => {
        recorded.grants.push(arg);
        return { data: {}, error: null };
      },
    },
  };
  const client = new Proxy(
    {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        recorded.rpcs.push({ fn, args });
        return { data: fn === "workspace_api_keys_disconnect" ? 2 : null, error: null };
      },
      auth: new Proxy(auth, { get: (t, p) => (t as never)[p] ?? noop }),
    },
    { get: (t, p) => (t as never)[p] ?? noop },
  );
  return { createClient: () => client };
});

import { webRuntime } from "./runtime.web";

beforeEach(() => {
  recorded.rpcs.length = 0;
  recorded.grants.length = 0;
});

describe("disconnecting an app from the key list", () => {
  it("my own connection ends everywhere, then my grant goes", async () => {
    await webRuntime.workspace.disconnectApp({
      id: "k1",
      oauthClientId: "app-1",
      createdBy: recorded.user,
      connectionId: "c1",
    });
    expect(recorded.rpcs).toEqual([
      { fn: "workspace_api_keys_disconnect", args: { p_connection_id: "c1" } },
    ]);
    expect(recorded.grants).toEqual([{ clientId: "app-1" }]);
  });

  it("someone else's revokes only its row, and their grant stays", async () => {
    await webRuntime.workspace.disconnectApp({
      id: "k2",
      oauthClientId: "app-1",
      createdBy: "00000000-0000-4000-8000-0000000000b2",
      connectionId: "c2",
    });
    expect(recorded.rpcs).toEqual([{ fn: "workspace_api_keys_revoke", args: { p_key_id: "k2" } }]);
    expect(recorded.grants).toEqual([]);
  });

  it("on a backend without connection ids, my row disconnects alone", async () => {
    await webRuntime.workspace.disconnectApp({
      id: "k3",
      oauthClientId: "app-1",
      createdBy: recorded.user,
      connectionId: null,
    });
    expect(recorded.rpcs.map((r) => r.fn)).toEqual(["workspace_api_keys_revoke"]);
    expect(recorded.grants).toEqual([{ clientId: "app-1" }]);
  });
});

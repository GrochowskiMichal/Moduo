// The consent screen's two calls (MCPO-5 follow-up, AO-11): the connection's
// workspaces and the other connections to the same app are read from
// workspace_api_keys_oauth_request (each other's levels from
// workspace_api_keys_my_connections), and Allow sends one list of workspaces
// to workspace_api_keys_connect_oauth_grant, with p_replace_ids and each
// di_id only when set. Runs the real runtime over a recording stand-in for
// the Supabase client.

import { beforeEach, describe, expect, it, rs } from "@rstest/core";

type Rpc = { fn: string; args: Record<string, unknown> };
const recorded = rs.hoisted(() => ({
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  /** What each rpc answers; a function sees the args. */
  answers: {} as Record<
    string,
    (args: Record<string, unknown>) => { data: unknown; error: unknown }
  >,
  user: "00000000-0000-4000-8000-0000000000a1",
  /** Every `.select(…)` a table read asked for, in order. */
  selects: [] as string[],
  /** What a table read answers, by its select; null answers `{}`. */
  select: null as null | ((columns: string) => { data: unknown; error: unknown }),
}));

rs.mock("@supabase/supabase-js", () => {
  const chain = (payload: Record<string, unknown> | null, columns?: string): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            const answer =
              columns !== undefined && recorded.select
                ? recorded.select(columns)
                : { data: payload ?? {}, error: null };
            return (resolve: (v: unknown) => unknown) => Promise.resolve(answer).then(resolve);
          }
          return (...args: unknown[]) => {
            if (prop === "select" && typeof args[0] === "string") {
              recorded.selects.push(args[0]);
              return chain(payload, args[0]);
            }
            return chain(payload, columns);
          };
        },
      },
    );
  const noop = () => ({ data: { subscription: { unsubscribe() {} } } });
  const auth = {
    onAuthStateChange: noop,
    getUser: async () => ({ data: { user: { id: recorded.user } }, error: null }),
    oauth: {
      getAuthorizationDetails: async () => ({ data: { client: { client_id: "c" } }, error: null }),
    },
  };
  const client = new Proxy(
    {
      from(this: { rest?: unknown } | undefined) {
        if (!this?.rest) throw new TypeError("undefined is not an object (evaluating 'this.rest')");
        return chain(null);
      },
      // supabase-js's rpc and from are methods that read this.rest: a detached call
      // (`const rpc = client.rpc; rpc(…)`) throws there, as it does in the app.
      rest: {},
      async rpc(this: { rest?: unknown } | undefined, fn: string, args: Record<string, unknown>) {
        if (!this?.rest) throw new TypeError("undefined is not an object (evaluating 'this.rest')");
        recorded.rpcs.push({ fn, args });
        const answer = recorded.answers[fn];
        return answer ? answer(args) : { data: null, error: null };
      },
      auth: new Proxy(auth, { get: (t, p) => (t as never)[p] ?? noop }),
    },
    { get: (t, p) => (t as never)[p] ?? noop },
  );
  return { createClient: () => client };
});

import { webRuntime } from "./runtime.web";

const WS = "00000000-0000-4000-8000-0000000000c3";
const calls = (): Rpc[] => recorded.rpcs;
const WS2 = "00000000-0000-4000-8000-0000000000c4";
const connected = () => ({
  data: {
    connection_id: "conn-1",
    name: "Claude",
    expires_at: null,
    include_private_chat: false,
    created: true,
    workspaces: [
      { id: "row-1", workspace_id: WS, scopes: { tasks: "view" }, di_id: null, added: true },
      { id: "row-2", workspace_id: WS2, scopes: { tasks: "edit" }, di_id: null, added: true },
    ],
    removed: [{ id: "row-0", workspace_id: "w-gone" }],
    moved_from: null,
    replaced: ["conn-old"],
  },
  error: null,
});
const input = {
  authorizationId: "auth-1",
  workspaces: [
    { workspaceId: WS, scopes: { tasks: "view" } },
    { workspaceId: WS2, scopes: { tasks: "edit" } },
  ],
  expiresInDays: 90,
  includePrivateChat: false,
};

beforeEach(() => {
  recorded.rpcs.length = 0;
  recorded.answers = {};
  recorded.selects.length = 0;
  recorded.select = null;
});

describe("connectOAuthApp", () => {
  it("sends every workspace in one grant, and leaves p_replace_ids out when nothing is ticked", async () => {
    recorded.answers.workspace_api_keys_connect_oauth_grant = connected;
    await webRuntime.workspace.connectOAuthApp(input);
    await webRuntime.workspace.connectOAuthApp({ ...input, replaceIds: [] });
    expect(calls().map((c) => c.fn)).toEqual([
      "workspace_api_keys_connect_oauth_grant",
      "workspace_api_keys_connect_oauth_grant",
    ]);
    expect(calls()[0].args).toEqual({
      p_authorization_id: "auth-1",
      p_workspaces: [
        { workspace_id: WS, scopes: { tasks: "view" } },
        { workspace_id: WS2, scopes: { tasks: "edit" } },
      ],
      p_expires_in_days: 90,
      p_include_private_chat: false,
    });
    for (const call of calls()) expect("p_replace_ids" in call.args).toBe(false);
  });

  it("sends the ticked ids and answers the connection", async () => {
    recorded.answers.workspace_api_keys_connect_oauth_grant = connected;
    const res = await webRuntime.workspace.connectOAuthApp({ ...input, replaceIds: ["conn-old"] });
    expect(calls()[0].args.p_replace_ids).toEqual(["conn-old"]);
    expect(res).toEqual({
      connectionId: "conn-1",
      created: true,
      workspaces: [
        { id: "row-1", workspaceId: WS, added: true },
        { id: "row-2", workspaceId: WS2, added: true },
      ],
      removed: [{ id: "row-0", workspaceId: "w-gone" }],
      replaced: ["conn-old"],
    });
  });

  it("refuses an answer without a connection", async () => {
    recorded.answers.workspace_api_keys_connect_oauth_grant = () => ({ data: null, error: null });
    await expect(webRuntime.workspace.connectOAuthApp(input)).rejects.toThrow(
      "Connecting returned nothing.",
    );
  });
});

describe("binding to a D.I. (ANW-3)", () => {
  const created = () => ({
    data: [
      {
        id: "key-1",
        name: "Nightly",
        key_prefix: "moduo_sk_1",
        scopes: { tasks: "view" },
        created_at: "2026-11-30T00:00:00.000Z",
        expires_at: null,
        secret: "moduo_sk_secret",
      },
    ],
    error: null,
  });
  const key = { workspaceId: WS, name: "Nightly", scopes: { tasks: "view" } };

  it("a key sends p_di_id only when bound, and answers the binding", async () => {
    recorded.answers.workspace_api_keys_create = created;
    const unbound = await webRuntime.workspace.createApiKey(key);
    await webRuntime.workspace.createApiKey({ ...key, diId: null });
    const bound = await webRuntime.workspace.createApiKey({ ...key, diId: "di-1" });
    expect("p_di_id" in calls()[0].args).toBe(false);
    expect("p_di_id" in calls()[1].args).toBe(false);
    expect(calls()[2].args.p_di_id).toBe("di-1");
    expect(unbound.diId).toBeNull();
    expect(bound.diId).toBe("di-1");
  });

  it("a connection's workspace sends di_id only when bound", async () => {
    recorded.answers.workspace_api_keys_connect_oauth_grant = connected;
    await webRuntime.workspace.connectOAuthApp({
      ...input,
      workspaces: [
        { workspaceId: WS, scopes: { tasks: "view" }, diId: null },
        { workspaceId: WS2, scopes: { tasks: "edit" }, diId: "di-1" },
      ],
    });
    const sent = calls()[0].args.p_workspaces as Record<string, unknown>[];
    expect("di_id" in sent[0]).toBe(false);
    expect(sent[1].di_id).toBe("di-1");
    expect("p_di_id" in calls()[0].args).toBe(false);
  });
});

describe("the key list (ANW-3)", () => {
  const row = {
    id: "key-1",
    workspace_id: WS,
    name: "Nightly",
    key_prefix: "moduo_sk_1",
    scopes: { tasks: "view" },
    created_by: recorded.user,
    created_at: "2026-11-30T00:00:00.000Z",
    last_used_at: null,
    di_id: "di-1",
  };

  it("reads each key's binding", async () => {
    recorded.select = () => ({ data: [row], error: null });
    const keys = await webRuntime.workspace.listApiKeys(WS);
    expect(keys.map((k) => k.diId)).toEqual(["di-1"]);
    expect(recorded.selects[0]).toContain("di_id");
  });

  it("fails loudly when the binding can't be read, never lists keys without it", async () => {
    recorded.select = (columns) =>
      columns.includes("di_id")
        ? { data: null, error: { code: "42501", message: "permission denied for table" } }
        : { data: [{ ...row, di_id: undefined }], error: null };
    await expect(webRuntime.workspace.listApiKeys(WS)).rejects.toThrow();
    expect(recorded.selects).toHaveLength(1);
  });
});

describe("readOAuthRequest", () => {
  const base = {
    client_id: "c",
    app_name: "Claude",
    client_domain: "claude.ai",
    client_scheme: "https",
    connection: null,
    full_workspace_ids: [],
  };

  it("maps the other connections, with each one's levels from my connections", async () => {
    recorded.answers.workspace_api_keys_oauth_request = () => ({
      data: {
        ...base,
        others: [
          {
            id: "conn-old",
            connection_id: "c-old",
            workspace_id: WS,
            workspace_ids: [WS, WS2],
            name: "Claude",
            created_at: "2026-10-21T09:00:00Z",
            last_used_at: null,
            recently_used: false,
          },
          { id: 5, workspace_id: WS },
        ],
      },
      error: null,
    });
    recorded.answers.workspace_api_keys_my_connections = () => ({
      data: [
        {
          connection_id: "c-old",
          expires_at: null,
          include_private_chat: true,
          workspaces: [
            { key_id: "k1", workspace_id: WS, scopes: { tasks: "edit" }, di_id: null },
            { key_id: "k2", workspace_id: WS2, scopes: { notes: "view" }, di_id: "di-2" },
          ],
        },
      ],
      error: null,
    });
    const req = await webRuntime.workspace.readOAuthRequest("auth-1");
    expect(req?.others).toEqual([
      {
        id: "conn-old",
        connectionId: "c-old",
        workspaceId: WS,
        workspaceIds: [WS, WS2],
        workspaces: [
          { workspaceId: WS, scopes: { tasks: "edit" }, diId: null },
          { workspaceId: WS2, scopes: { notes: "view" }, diId: "di-2" },
        ],
        expiresAt: null,
        includePrivateChat: true,
        name: "Claude",
        createdAt: "2026-10-21T09:00:00Z",
        lastUsedAt: null,
        recentlyUsed: false,
      },
    ]);
  });

  it("still reads the others when their levels can't be read", async () => {
    recorded.answers.workspace_api_keys_oauth_request = () => ({
      data: { ...base, others: [{ id: "conn-old", workspace_id: WS, created_at: "x" }] },
      error: null,
    });
    recorded.answers.workspace_api_keys_my_connections = () => ({
      data: null,
      error: { code: "PGRST202", message: "not found" },
    });
    const req = await webRuntime.workspace.readOAuthRequest("auth-1");
    expect(req?.others[0]).toMatchObject({ id: "conn-old", workspaceIds: [WS], workspaces: [] });
  });

  it("reads the connection's workspaces (AO-S4), or its one row before it", async () => {
    const conn = {
      id: "row-1",
      connection_id: "conn-1",
      workspace_id: WS,
      name: "Claude",
      scopes: { tasks: "edit" },
      expires_at: null,
      include_private_chat: true,
    };
    recorded.answers.workspace_api_keys_oauth_request = () => ({
      data: {
        ...base,
        connection: {
          ...conn,
          workspaces: [
            { id: "row-1", workspace_id: WS, scopes: { tasks: "edit" }, di_id: null },
            { id: "row-2", workspace_id: WS2, scopes: { notes: "view" }, di_id: "di-1" },
          ],
        },
      },
      error: null,
    });
    const req = await webRuntime.workspace.readOAuthRequest("auth-1");
    expect(req?.connection?.connectionId).toBe("conn-1");
    expect(req?.connection?.workspaces).toEqual([
      { workspaceId: WS, scopes: { tasks: "edit" }, diId: null },
      { workspaceId: WS2, scopes: { notes: "view" }, diId: "di-1" },
    ]);
    // No others: no second read.
    expect(calls().map((c) => c.fn)).toEqual(["workspace_api_keys_oauth_request"]);

    recorded.answers.workspace_api_keys_oauth_request = () => ({
      data: { ...base, connection: { ...conn, connection_id: undefined } },
      error: null,
    });
    const before = await webRuntime.workspace.readOAuthRequest("auth-1");
    expect(before?.connection?.connectionId).toBeNull();
    expect(before?.connection?.workspaces).toEqual([
      { workspaceId: WS, scopes: { tasks: "edit" }, diId: null },
    ]);
  });

  it("reads no others from a database that doesn't answer them yet", async () => {
    recorded.answers.workspace_api_keys_oauth_request = () => ({ data: base, error: null });
    expect((await webRuntime.workspace.readOAuthRequest("auth-1"))?.others).toEqual([]);
  });
});

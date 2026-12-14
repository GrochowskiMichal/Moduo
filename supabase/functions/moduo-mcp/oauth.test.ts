/**
 * Apps sign in to the connector with OAuth (MCPO-3, specs/mcp-oauth.md AC3,
 * AC4; Assumptions #2, #3, #9).
 *
 * The whole function (index.ts, as Deno.serve gets it) with the project's API
 * faked at `fetch`, under real supabase-js and `@supabase/server`: tokens are
 * ES256 JWTs signed here with a key whose public half is the project's JWKS
 * (SUPABASE_JWKS), so the real verification runs. The fake answers the
 * connection rows, the membership check and the effective-scopes RPC, and
 * records which client (the key header) made each call.
 */

import { afterAll, beforeAll, describe, expect, it, rs } from "@rstest/core";

rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

type Row = Record<string, unknown>;

const BASE = "http://oauth.local";
const ENDPOINT = `${BASE}/functions/v1/moduo-mcp`;
const METADATA = `${ENDPOINT}/oauth-protected-resource`;
const WS = "11111111-1111-4111-8111-111111111111";
const OTHER_WS = "11111111-1111-4111-8111-222222222222";
const ALEX = "22222222-2222-4222-8222-222222222222";
const SAM = "22222222-2222-4222-8222-333333333333";
const CLAUDE = "55555555-5555-4555-8555-555555555555";
const DESKTOP = "55555555-5555-4555-8555-666666666666";
const CHATGPT = "55555555-5555-4555-8555-777777777777";
const GONE = "55555555-5555-4555-8555-888888888888";
const LEFT = "55555555-5555-4555-8555-999999999999";
// AO-S4: Robin's Claude reaches Personal and Work; Robin is also in Third.
const PERSONAL = "11111111-1111-4111-8111-333333333333";
const WORK = "11111111-1111-4111-8111-444444444444";
const THIRD = "11111111-1111-4111-8111-555555555555";
const ROBIN = "22222222-2222-4222-8222-444444444444";
const NAMES: Record<string, string> = {
  [WS]: "Moduo Labs",
  [OTHER_WS]: "Elsewhere",
  [PERSONAL]: "Personal",
  [WORK]: "Work",
  [THIRD]: "Third",
};

/** Connection rows (workspace_api_keys with oauth_client_id). */
const connections: Row[] = [
  conn("conn-live", ALEX, CLAUDE, { scopes: { tasks: "view" } }),
  conn("conn-revoked", ALEX, DESKTOP, { revoked_at: "2026-10-20T00:00:00.000Z" }),
  conn("conn-expired", ALEX, CHATGPT, { expires_at: "2026-10-01T00:00:00.000Z" }),
  conn("conn-other-ws", ALEX, LEFT, { workspace_id: OTHER_WS }),
  conn("conn-sam", SAM, CLAUDE, { scopes: { tasks: "edit" } }),
  conn("conn-personal", ROBIN, CLAUDE, { workspace_id: PERSONAL, scopes: { tasks: "edit" } }),
  conn("conn-work", ROBIN, CLAUDE, { workspace_id: WORK, scopes: { tasks: "view", notes: "view" } }),
];
const members = new Set([
  `${WS}:${ALEX}`,
  `${WS}:${SAM}`,
  `${PERSONAL}:${ROBIN}`,
  `${WORK}:${ROBIN}`,
  `${THIRD}:${ROBIN}`,
]);

function conn(id: string, person: string, client: string, extra: Row = {}): Row {
  return {
    id,
    workspace_id: WS,
    name: "Claude",
    scopes: { tasks: "edit" },
    created_by: person,
    revoked_at: null,
    expires_at: null,
    last_used_at: "2026-10-23T08:59:30.000Z",
    oauth_client_id: client,
    ...extra,
  };
}

/** AO-S5: each workspace's agent policy (allowed when unset). */
const policies: Record<string, string> = {};
/** AO-S5: a pasted key in Moduo Labs, Alex's, Tasks: Edit. */
const PASTED_SECRET = `moduo_sk_${"ab".repeat(24)}`;
const pastedKey = conn("key-pasted", ALEX, CLAUDE, { name: "Script", oauth_client_id: null });
let pastedHash = "";

/** Every call the request under test made: which client, what. */
let calls: Array<{ client: string; method: string; path: string }> = [];

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const url = new URL(req.url);
  calls.push({
    client: req.headers.get("x-moduo-key-id") ?? "admin",
    method: req.method,
    path: decodeURIComponent(url.pathname + url.search),
  });
  const q = (name: string) => url.searchParams.get(name);
  const rest = url.pathname.replace(/^\/rest\/v1\//, "");
  let data: unknown = [];
  if (rest === "rpc/module_api_key_effective_scopes") {
    const body = JSON.parse(await req.text()) as { p_key_id: string };
    data = [...connections, pastedKey].find((c) => c.id === body.p_key_id)?.scopes ?? {};
  } else if (rest === "workspace_api_keys" && req.method === "GET") {
    data = q("key_hash") === `eq.${pastedHash}` ? [pastedKey] : [];
  } else if (rest === "rpc/workspace_api_keys__app_connection") {
    // As the SQL lookup: the person's live, unexpired rows for the app, in
    // workspaces they are still a member of.
    const body = JSON.parse(await req.text()) as { p_person: string; p_client_id: string };
    data = connections
      .filter((c) => c.created_by === body.p_person && c.oauth_client_id === body.p_client_id)
      .filter((c) => c.revoked_at === null && (c.expires_at === null || Date.parse(String(c.expires_at)) > Date.now()))
      .filter((c) => members.has(`${c.workspace_id}:${c.created_by}`))
      .map((c) => ({ ...c, workspace_name: NAMES[String(c.workspace_id)] }));
  } else if (rest === "workspaces") {
    const id = String(q("id")?.slice(3));
    // "unread": an answer without the value (the policy can't be told).
    data = [
      policies[id] === "unread"
        ? { name: NAMES[id] ?? "Moduo Labs" }
        : { name: NAMES[id] ?? "Moduo Labs", agent_policy: policies[id] ?? "allowed" },
    ];
  }
  if (Array.isArray(data) && req.headers.get("accept")?.includes("vnd.pgrst.object")) {
    if (data.length !== 1) return Response.json({ code: "PGRST116", message: "no rows" }, { status: 406 });
    data = data[0];
  }
  return Response.json(data);
}

// ── Tokens ───────────────────────────────────────────────────────────────────

let signingKey: CryptoKey;
let strangerKey: CryptoKey;
const KID = "oauth-test-key";

const b64url = (bytes: Uint8Array | string) =>
  Buffer.from(bytes).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

async function jwt(claims: Row, key: CryptoKey = signingKey): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: KID }));
  const payload = b64url(
    JSON.stringify({ iss: `${BASE}/auth/v1`, aud: "authenticated", iat: now, exp: now + 3600, role: "authenticated", ...claims }),
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${b64url(new Uint8Array(signature))}`;
}

const appToken = (person: string, client: string, extra: Row = {}) =>
  jwt({ sub: person, client_id: client, session_id: "66666666-6666-4666-8666-666666666666", ...extra });

// ── The function ─────────────────────────────────────────────────────────────

let serve: (req: Request) => Promise<Response>;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  signingKey = pair.privateKey;
  strangerKey = ((await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair).privateKey;
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const env: Record<string, string> = {
    SUPABASE_URL: BASE,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_oauth" }),
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "sb_publishable_oauth" }),
    SUPABASE_JWKS: JSON.stringify({ keys: [{ ...publicJwk, kid: KID, alg: "ES256", use: "sig" }] }),
    SUPABASE_FUNCTION_SLUG: "moduo-mcp",
  };
  Object.assign(process.env, env);
  let handler: ((req: Request) => Promise<Response>) | undefined;
  (globalThis as any).Deno = {
    env: { get: (k: string) => env[k] },
    serve: (h: (req: Request) => Promise<Response>) => {
      handler = h;
    },
  };
  pastedHash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(PASTED_SECRET))),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  rs.spyOn(globalThis, "fetch").mockImplementation(fakeFetch);
  await import("./index.ts");
  if (!handler) throw new Error("index.ts did not call Deno.serve");
  serve = handler;
});

afterAll(() => {
  rs.restoreAllMocks();
});

async function post(body: unknown, authorization?: string) {
  calls = [];
  const res = await serve(
    new Request(ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(authorization ? { authorization } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  return {
    status: res.status,
    challenge: res.headers.get("www-authenticate"),
    exposed: (res.headers.get("access-control-expose-headers") ?? "").toLowerCase().split(/\s*,\s*/),
    body: (await res.json()) as any,
  };
}

const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list" };

describe("401 points at discovery", () => {
  it("answers a call without credentials with a 401 naming the protected-resource document", async () => {
    const res = await post(listTools);
    expect(res.status).toBe(401);
    expect(res.challenge).toBe(`Bearer resource_metadata="${METADATA}"`);
    // Pasted-key clients keep reading the same words.
    expect(res.body.error).toMatch(/^Missing, invalid, revoked or expired API key/);
    // A browser hides the challenge from a client in a web page unless it is exposed.
    expect(res.exposed).toContain("www-authenticate");
  });

  it("serves the protected-resource document naming the project's Supabase Auth", async () => {
    const res = await serve(new Request(METADATA, { method: "GET" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(await res.json()).toEqual({
      resource: ENDPOINT,
      authorization_servers: [`${BASE}/auth/v1`],
      bearer_methods_supported: ["header"],
    });
  });

  it("lets a browser client read the document cross-origin", async () => {
    const res = await serve(new Request(METADATA, { method: "OPTIONS" }));
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-methods")).toContain("GET");
  });

  it("answers a bearer that isn't a token (a mistyped key) with the pasted-key words", async () => {
    const res = await post(listTools, "Bearer moduo_sk_typo");
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/^Missing, invalid, revoked or expired API key/);
    expect((await post(listTools, "Bearer sk-not-a-token")).body.error).toMatch(/^Missing, invalid/);
  });

  it("still answers a bad pasted key with its own words, plus the discovery header", async () => {
    const res = await post(listTools, `Bearer moduo_sk_${"0".repeat(48)}`);
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/^Missing, invalid, revoked or expired API key/);
    expect(res.challenge).toBe(`Bearer resource_metadata="${METADATA}"`);
    // A pasted key is never tried as a token, nor looked up as a connection.
    expect(calls.map((c) => c.path).filter((p) => p.includes("oauth_client_id"))).toEqual([]);
  });
});

describe("token maps to its connection", () => {
  it("reaches the tools the connection's access allows, as the connection", async () => {
    const res = await post(listTools, `Bearer ${await appToken(ALEX, CLAUDE)}`);
    expect(res.status).toBe(200);
    const names: string[] = res.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("tasks_list");
    expect(names).not.toContain("tasks_create");
    expect(names.some((n) => n.startsWith("notes_"))).toBe(false);
    expect(calls[0].path).toBe("/rest/v1/rpc/workspace_api_keys__app_connection");
    // One workspace: the tools list exactly as before, with no workspace argument.
    const list = res.body.result.tools.find((t: { name: string }) => t.name === "tasks_list");
    expect(list.inputSchema.properties.workspace).toBeUndefined();
  });

  it("runs a tool with the connection's key header, so the trail reads via the app", async () => {
    const res = await post(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "tasks_list", arguments: {} } },
      `Bearer ${await appToken(ALEX, CLAUDE)}`,
    );
    expect(res.status).toBe(200);
    const toolCalls = calls.filter((c) => c.client !== "admin");
    expect(toolCalls.length).toBeGreaterThan(0);
    expect(new Set(toolCalls.map((c) => c.client))).toEqual(new Set(["conn-live"]));
  });

  it("tells two people's connections to the same app apart", async () => {
    const res = await post(listTools, `Bearer ${await appToken(SAM, CLAUDE)}`);
    const names: string[] = res.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("tasks_create");
  });

  const refused: Array<[string, () => Promise<string>]> = [
    ["a disconnected connection", () => appToken(ALEX, DESKTOP)],
    ["an expired connection", () => appToken(ALEX, CHATGPT)],
    ["an app never connected", () => appToken(ALEX, GONE)],
    ["a connection in a workspace the person left", () => appToken(ALEX, LEFT)],
    ["a person's own session token (no client_id)", () => jwt({ sub: ALEX })],
    ["a token signed by another key", () => jwt({ sub: ALEX, client_id: CLAUDE }, strangerKey)],
    ["an expired token", () => appToken(ALEX, CLAUDE, { exp: Math.floor(Date.now() / 1000) - 60 })],
    ["an anonymous token", () => appToken(ALEX, CLAUDE, { role: "anon" })],
    ["a client_id that isn't an id", () => appToken(ALEX, "claude")],
  ];
  for (const [name, token] of refused) {
    it(`refuses ${name} with 401 invalid_token`, async () => {
      const res = await post(listTools, `Bearer ${await token()}`);
      expect(res.status).toBe(401);
      expect(res.body.error).toBe("invalid_token");
      expect(res.body.error_description).toContain("Sign in again");
      expect(res.challenge).toBe(
        `Bearer error="invalid_token", error_description="${res.body.error_description}", resource_metadata="${METADATA}"`,
      );
      expect(res.exposed).toContain("www-authenticate");
      // Refused before any tool ran.
      expect(calls.filter((c) => c.client !== "admin")).toEqual([]);
    });
  }
});

describe("one connection, several workspaces (AO-S4)", () => {
  const call = (name: string, args: Row) => ({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: args } });
  const keyed = () => new Set(calls.filter((c) => c.client !== "admin").map((c) => c.client));
  const robin = () => appToken(ROBIN, CLAUDE);

  it("lists every tool some workspace allows, each naming its workspace", async () => {
    const res = await post(listTools, `Bearer ${await robin()}`);
    expect(res.status).toBe(200);
    const tools: Array<{ name: string; inputSchema: any }> = res.body.result.tools;
    const names = tools.map((t) => t.name);
    // Edit on Tasks in Personal, View on Notes in Work.
    expect(names).toContain("tasks_create");
    expect(names).toContain("notes_list");
    for (const tool of tools) {
      expect(tool.inputSchema.required[0]).toBe("workspace");
      expect(tool.inputSchema.properties.workspace.type).toBe("string");
    }
    expect(tools[0].inputSchema.properties.workspace.description).toContain('"Personal" and "Work"');
  });

  it("names both workspaces and their access in the instructions", async () => {
    const res = await post(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
      `Bearer ${await robin()}`,
    );
    const instructions: string = res.body.result.instructions;
    expect(instructions).toContain(`"Personal" (id ${PERSONAL}; access: tasks=edit`);
    expect(instructions).toContain(`"Work" (id ${WORK}; access: tasks=view`);
    expect(instructions).toContain("Settings → Connected apps");
  });

  it("runs a call with the named workspace's key, by name or by id", async () => {
    let res = await post(call("tasks_list", { workspace: "work" }), `Bearer ${await robin()}`);
    expect(res.body.result.isError).toBeUndefined();
    expect(keyed()).toEqual(new Set(["conn-work"]));
    res = await post(call("tasks_list", { workspace: PERSONAL }), `Bearer ${await robin()}`);
    expect(res.body.result.isError).toBeUndefined();
    expect(keyed()).toEqual(new Set(["conn-personal"]));
  });

  it("does the same for a 2026-07-28 client (Claude), early answers and SDK runs alike", async () => {
    const _meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "claude-ai", version: "0.1.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const modern = (args: Row) => ({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { _meta, name: "tasks_list", arguments: args } });
    let res = await post(modern({ workspace: "Third" }), `Bearer ${await robin()}`);
    expect(res.body.result.resultType).toBe("complete");
    expect(res.body.result.content[0].text).toMatch(/^Not connected to this workspace\./);
    expect(keyed()).toEqual(new Set());
    res = await post(modern({ workspace: "Work" }), `Bearer ${await robin()}`);
    expect(res.body.result.resultType).toBe("complete");
    expect(res.body.result.isError).toBeUndefined();
    expect(keyed()).toEqual(new Set(["conn-work"]));
  });

  it("asks which workspace when a call names none", async () => {
    const res = await post(call("tasks_list", {}), `Bearer ${await robin()}`);
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toBe(
      'This connection reaches more than one Moduo workspace: "Personal" and "Work". Name one in the workspace argument.',
    );
    expect(keyed()).toEqual(new Set());
  });

  it("checks a tool against the named workspace's access", async () => {
    const res = await post(call("tasks_create", { workspace: "Work", title: "x" }), `Bearer ${await robin()}`);
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toContain("can't use tasks_create: it needs Tasks: Edit");
    expect(keyed()).toEqual(new Set());
  });

  const outside: Array<[string, string]> = [
    ["a workspace Robin is in but didn't connect", "Third"],
    ["the same, by id", THIRD],
    ["a workspace that doesn't exist", "11111111-1111-4111-8111-999999999999"],
    ["someone else's workspace", "Moduo Labs"],
  ];
  for (const [label, workspace] of outside) {
    it(`answers "not connected" for ${label}, touching nothing`, async () => {
      const res = await post(call("tasks_list", { workspace }), `Bearer ${await robin()}`);
      expect(res.status).toBe(200);
      expect(res.body.result.isError).toBe(true);
      expect(res.body.result.content[0].text).toBe(
        'Not connected to this workspace. This connection reaches "Personal" and "Work"; to add another, its person opens Moduo → Settings → Connected apps.',
      );
      expect(keyed()).toEqual(new Set());
    });
  }

  it("answers a one-workspace connection the same for another workspace, and runs its own", async () => {
    let res = await post(call("tasks_list", { workspace: "Elsewhere" }), `Bearer ${await appToken(ALEX, CLAUDE)}`);
    expect(res.body.result.content[0].text).toBe(
      'Not connected to this workspace. This connection reaches "Moduo Labs"; to add another, its person opens Moduo → Settings → Connected apps.',
    );
    expect(keyed()).toEqual(new Set());
    res = await post(call("tasks_list", { workspace: "Moduo Labs" }), `Bearer ${await appToken(ALEX, CLAUDE)}`);
    expect(res.body.result.isError).toBeUndefined();
    expect(keyed()).toEqual(new Set(["conn-live"]));
  });

  it("drops a workspace the person has left, and keeps the rest", async () => {
    members.delete(`${WORK}:${ROBIN}`);
    try {
      const res = await post(listTools, `Bearer ${await robin()}`);
      const tools: Array<{ name: string; inputSchema: any }> = res.body.result.tools;
      // One workspace left: no workspace argument, and Work's Notes are gone.
      expect(tools.map((t) => t.name)).not.toContain("notes_list");
      expect(tools[0].inputSchema.properties.workspace).toBeUndefined();
    } finally {
      members.add(`${WORK}:${ROBIN}`);
    }
  });
});

describe("agent policy (AO-S5)", () => {
  const call = (name: string, args: Row) => ({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name, arguments: args } });
  const keyed = () => new Set(calls.filter((c) => c.client !== "admin").map((c) => c.client));
  const robin = () => appToken(ROBIN, CLAUDE);
  const withPolicies = async (set: Record<string, string>, run: () => Promise<void>) => {
    Object.assign(policies, set);
    try {
      await run();
    } finally {
      for (const id of Object.keys(set)) delete policies[id];
    }
  };
  const OFF_IN_WORK =
    'The owner has turned agents off in "Work", so this connection is paused there. It works again when they allow agents.';

  it("pauses a workspace whose agents are Off, and keeps the connection's others working", () =>
    withPolicies({ [WORK]: "off" }, async () => {
      // Work alone held Notes: View, so nothing of Notes is listed.
      const listed = await post(listTools, `Bearer ${await robin()}`);
      expect(listed.status).toBe(200);
      const names = listed.body.result.tools.map((t: { name: string }) => t.name);
      expect(names).toContain("tasks_create");
      expect(names).not.toContain("notes_list");
      let res = await post(call("tasks_list", { workspace: "Work" }), `Bearer ${await robin()}`);
      expect(res.body.result.isError).toBe(true);
      expect(res.body.result.content[0].text).toBe(OFF_IN_WORK);
      expect(keyed()).toEqual(new Set());
      res = await post(call("tasks_list", { workspace: "Personal" }), `Bearer ${await robin()}`);
      expect(res.body.result.isError).toBeUndefined();
      expect(keyed()).toEqual(new Set(["conn-personal"]));
    }));

  it("says so in the instructions", () =>
    withPolicies({ [WORK]: "off" }, async () => {
      const res = await post(
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
        `Bearer ${await robin()}`,
      );
      expect(res.body.result.instructions).toContain(`"Work" (id ${WORK}; can't be used now: ${OFF_IN_WORK})`);
    }));

  it("answers 403 with the owner's words when every workspace is Off, never a 401 that reopens sign-in", () =>
    withPolicies({ [WORK]: "off", [PERSONAL]: "off" }, async () => {
      const res = await post(listTools, `Bearer ${await robin()}`);
      expect(res.status).toBe(403);
      expect(res.challenge).toBeNull();
      expect(res.body.error).toMatch(/^The owner has turned agents off in "(Personal|Work)", so this connection is paused there\./);
    }));

  it("pauses a one-workspace connection the same way", () =>
    withPolicies({ [WS]: "off" }, async () => {
      const res = await post(listTools, `Bearer ${await appToken(ALEX, CLAUDE)}`);
      expect(res.status).toBe(403);
      expect(res.body.error).toBe(
        'The owner has turned agents off in "Moduo Labs", so this connection is paused there. It works again when they allow agents.',
      );
    }));

  it("pauses a pasted key too", async () => {
    let res = await post(listTools, `Bearer ${PASTED_SECRET}`);
    expect(res.status).toBe(200);
    await withPolicies({ [WS]: "off" }, async () => {
      res = await post(listTools, `Bearer ${PASTED_SECRET}`);
      expect(res.status).toBe(403);
      expect(res.body.error).toBe(
        "The owner has turned agents off in this workspace, so this key is paused. It works again when they allow agents.",
      );
    });
  });

  it("lets agents read, never change, under View only, whatever the key's levels", () =>
    withPolicies({ [PERSONAL]: "view_only" }, async () => {
      const listed = await post(listTools, `Bearer ${await robin()}`);
      const tools = listed.body.result.tools as Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>;
      // Personal's Tasks: Edit no longer lists a write tool; Work's View tools stay.
      expect(tools.map((t) => t.name)).not.toContain("tasks_create");
      expect(tools.map((t) => t.name)).toContain("tasks_list");
      expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
      let res = await post(call("tasks_create", { workspace: "Personal", title: "x" }), `Bearer ${await robin()}`);
      expect(res.body.result.isError).toBe(true);
      expect(res.body.result.content[0].text).toBe(
        "The owner allows View only in this workspace: agents can read here, not change anything.",
      );
      expect(keyed()).toEqual(new Set());
      res = await post(call("tasks_list", { workspace: "Personal" }), `Bearer ${await robin()}`);
      expect(res.body.result.isError).toBeUndefined();
      expect(keyed()).toEqual(new Set(["conn-personal"]));
      res = await post(
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
        `Bearer ${await robin()}`,
      );
      expect(res.body.result.instructions).toContain(`"Personal" (id ${PERSONAL}; access: tasks=edit`);
      expect(res.body.result.instructions).toContain("; the owner allows View only)");
    }));

  it("leaves the decision to the database when the policy can't be read", () =>
    withPolicies({ [PERSONAL]: "unread", [WORK]: "unread" }, async () => {
      // No value reads as "can't tell": listed by the key's levels, and the
      // database caps every call by the policy (module_api_key_scope).
      const res = await post(listTools, `Bearer ${await robin()}`);
      expect(res.status).toBe(200);
      expect(res.body.result.tools.map((t: { name: string }) => t.name)).toContain("tasks_create");
    }));

  it("reads a value outside the vocabulary as Off", () =>
    withPolicies({ [WORK]: "sometimes" }, async () => {
      const res = await post(call("tasks_list", { workspace: "Work" }), `Bearer ${await robin()}`);
      expect(res.body.result.content[0].text).toBe(OFF_IN_WORK);
    }));
});

describe("two addresses: the Supabase URL and mcp.moduo.app", () => {
  // What infra/mcp-proxy adds to every request it forwards.
  const viaProxy = { "x-moduo-mcp-origin": "https://mcp.moduo.app" };
  const PUBLIC_METADATA = "https://mcp.moduo.app/oauth-protected-resource";

  async function postWith(headers: Record<string, string>, authorization?: string) {
    const res = await serve(
      new Request(ENDPOINT, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(authorization ? { authorization } : {}),
          ...headers,
        },
        body: JSON.stringify(listTools),
      }),
    );
    return { status: res.status, challenge: res.headers.get("www-authenticate"), body: (await res.json()) as any };
  }

  it("points a client that came through mcp.moduo.app at mcp.moduo.app's document", async () => {
    const res = await postWith(viaProxy);
    expect(res.status).toBe(401);
    expect(res.challenge).toBe(`Bearer resource_metadata="${PUBLIC_METADATA}"`);
  });

  it("names mcp.moduo.app as the resource, and still the project's Supabase Auth as the sign-in", async () => {
    const res = await serve(new Request(METADATA, { method: "GET", headers: viaProxy }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      resource: "https://mcp.moduo.app",
      authorization_servers: [`${BASE}/auth/v1`],
      bearer_methods_supported: ["header"],
    });
  });

  it("names mcp.moduo.app in a refused token's challenge too", async () => {
    const res = await postWith(viaProxy, `Bearer ${await appToken(ALEX, DESKTOP)}`);
    expect(res.status).toBe(401);
    expect(res.challenge).toContain(`resource_metadata="${PUBLIC_METADATA}"`);
  });

  it("serves the tools the same through mcp.moduo.app", async () => {
    const res = await postWith(viaProxy, `Bearer ${await appToken(ALEX, CLAUDE)}`);
    expect(res.status).toBe(200);
    expect(res.body.result.tools.map((t: { name: string }) => t.name)).toContain("tasks_list");
  });

  const spoofed = ["https://evil.example", "https://mcp.moduo.app.evil.example", "http://mcp.moduo.app", ""];
  for (const origin of spoofed) {
    it(`keeps the Supabase URL for a forwarded origin it doesn't know (${JSON.stringify(origin)})`, async () => {
      const headers = { "x-moduo-mcp-origin": origin };
      expect((await postWith(headers)).challenge).toBe(`Bearer resource_metadata="${METADATA}"`);
      const doc = await (await serve(new Request(METADATA, { method: "GET", headers }))).json();
      expect(doc.resource).toBe(ENDPOINT);
    });
  }
});

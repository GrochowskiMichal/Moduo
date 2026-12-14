// ANW-1 (specs/anw-v1.md decision 4): the connector hides ANW tools. A key's
// context carries its workspace's features, loaded in liveKey; the ANW module
// lists and serves its tools only to a key whose workspace has 'anw' on.

import { describe, expect, it, rs } from "@rstest/core";

// tasks.ts pulls rrule from esm.sh, which only Deno can load; nothing here uses it.
rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

import { anwConnectorModule } from "./modules/anw.ts";
import { connectorModules, findTool, type KeyContext, type ToolDef, toolAllowed, toolRefusal, toolsForKey } from "./registry.ts";
import { answerMessage, authenticate, handleMcpRequest } from "./server.ts";
import { callOp } from "./tasks-helpers.ts";
import { callThroughSdk, listThroughSdk } from "./through-sdk.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CREATOR = "33333333-3333-4333-8333-333333333333";
const SECRET = `moduo_sk_${"ab".repeat(24)}`;

const key = (features: string[]): KeyContext =>
  ({
    id: "key-1",
    workspaceId: WS,
    name: "Claude",
    createdBy: CREATOR,
    scopes: { tasks: "edit", notes: "edit", calendar: "edit", contacts: "edit", email: "edit", chat: "edit", links: "edit" },
    features,
  }) as KeyContext;

/** A probe tool in the ANW module, so the rule is tested whatever tools it has today. */
const probe: ToolDef = {
  name: "anw_probe",
  description: "probe",
  inputSchema: { type: "object", properties: {} },
  access: "view",
  hints: "read",
  handler: async () => null,
};

type Row = Record<string, unknown>;

/** In-memory supabase-js for authenticate(): tables filtered by .eq(), one RPC. */
function fakeAdmin(tables: Record<string, Row[]>, opts: { featuresError?: boolean } = {}) {
  const reads: string[] = [];
  const from = (table: string) => {
    reads.push(table);
    const filters: [string, unknown][] = [];
    const rows = () => (tables[table] ?? []).filter((r) => filters.every(([k, v]) => !(k in r) || r[k] === v));
    const answer = () =>
      table === "workspace_features" && opts.featuresError
        ? { data: null, error: { code: "XX000", message: "boom" } }
        : { data: rows(), error: null };
    const chain: Record<string, unknown> = {
      select: () => chain,
      update: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      limit: () => chain,
      eq: (k: string, v: unknown) => {
        filters.push([k, v]);
        return chain;
      },
      maybeSingle: () => {
        const a = answer();
        return Promise.resolve(a.error ? a : { data: (a.data as Row[])[0] ?? null, error: null });
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(answer()).then(resolve, reject),
    };
    return chain;
  };
  const rpc = (fn: string) =>
    Promise.resolve(
      fn === "module_api_key_effective_scopes"
        ? { data: { tasks: "edit", notes: "view" }, error: null }
        : { data: null, error: { code: "PGRST202", message: "missing" } },
    );
  return { admin: { from, rpc } as never, reads };
}

const keyRow = (workspaceId: string) => ({
  id: "key-1",
  workspace_id: workspaceId,
  name: "Claude",
  scopes: { tasks: "edit" },
  created_by: CREATOR,
  revoked_at: null,
  expires_at: null,
  last_used_at: new Date().toISOString(),
});

const request = () => new Request("https://example.test/moduo-mcp", { headers: { authorization: `Bearer ${SECRET}` } });

describe("ANW connector module", () => {
  it("is registered as the 'anw' module, its tools named anw_*", () => {
    expect(connectorModules).toContain(anwConnectorModule);
    expect(anwConnectorModule.module).toBe("anw");
    expect(anwConnectorModule.keyAccess).toBeDefined();
    for (const tool of anwConnectorModule.tools) expect(tool.name.startsWith("anw_")).toBe(true);
  });

  it("ANW tools are not listed for a workspace that is off", () => {
    const off = key([]);
    const on = key(["anw"]);
    expect(anwConnectorModule.keyAccess?.allows(off)).toBe(false);
    expect(anwConnectorModule.keyAccess?.allows(on)).toBe(true);
    expect(toolAllowed(off, "anw", probe)).toBe(false);
    expect(toolAllowed(on, "anw", probe)).toBe(true);
    // Even a key with Edit on every module lists no ANW tool while the workspace is off.
    const listed = new Set(toolsForKey(off).map((t) => t.name));
    for (const tool of anwConnectorModule.tools) expect(listed.has(tool.name)).toBe(false);
    expect([...listed].some((name) => name.startsWith("anw_"))).toBe(false);
    // Turning it on doesn't change any other module's tools.
    const others = (k: KeyContext) => toolsForKey(k).map((t) => t.name).filter((n) => !n.startsWith("anw_"));
    expect(others(on)).toEqual(others(off));
  });

  it("a key carries its own workspace's features, loaded when it's verified", async () => {
    const features = [
      { workspace_id: WS, feature: "anw" },
      { workspace_id: OTHER, feature: "anw" },
    ];
    const on = fakeAdmin({ workspace_api_keys: [keyRow(WS)], workspace_features: features });
    const onKey = await authenticate(request(), on.admin);
    expect(onKey?.features).toEqual(["anw"]);
    expect(on.reads).toContain("workspace_features");

    // Another workspace's switch never leaks into this key.
    const off = fakeAdmin({ workspace_api_keys: [keyRow(WS)], workspace_features: [{ workspace_id: OTHER, feature: "anw" }] });
    const offKey = await authenticate(request(), off.admin);
    expect(offKey).not.toBeNull();
    expect(offKey?.features).toEqual([]);
  });

  it("a failed features read leaves the key working, with ANW off", async () => {
    const broken = fakeAdmin(
      { workspace_api_keys: [keyRow(WS)], workspace_features: [{ workspace_id: WS, feature: "anw" }] },
      { featuresError: true },
    );
    const k = await authenticate(request(), broken.admin);
    expect(k).not.toBeNull();
    expect(k?.features).toEqual([]);
  });
});

describe("anw_threads (ANW-7, AC11)", () => {
  const TASK = "44444444-4444-4444-8444-444444444444";
  const ROOT = "55555555-5555-4555-8555-555555555555";
  const MY_DI = "66666666-6666-4666-8666-666666666666";

  function fakeDb(rows: Row[]) {
    const calls: Array<{ fn: string; params: Row }> = [];
    const db = {
      rpc: async (fn: string, params: Row) => {
        calls.push({ fn, params });
        return { data: rows, error: null };
      },
      from: (table: string) => {
        throw new Error(`table read: ${table}`);
      },
    };
    return { db: db as never, calls };
  }

  it("is an ANW read, listed only while ANW is on", () => {
    const tool = anwConnectorModule.tools.find((t) => t.name === "anw_threads");
    expect(tool?.hints).toBe("read");
    expect(toolsForKey(key(["anw"])).some((t) => t.name === "anw_threads")).toBe(true);
    expect(toolsForKey(key([])).some((t) => t.name === "anw_threads")).toBe(false);
  });

  it("lists the open threads about items my person is connected to, through anw_threads_for_me", async () => {
    const { db, calls } = fakeDb([
      {
        root_id: ROOT,
        di_act: "ask",
        topic_type: "task",
        topic_id: TASK,
        topic_label: "Launch",
        body: "Can we move [@Ana](moduo://person/77777777-7777-4777-8777-777777777777) to Friday?",
        di_id: MY_DI,
        author_label: "D.I. Mike",
        addressed_di: null,
        addressed_to_me: true,
        reply_count: 2,
        last_reply_at: "2026-12-01T10:05:00Z",
        created_at: "2026-12-01T10:00:00Z",
      },
    ]);
    const out = await callThroughSdk("anw_threads", {}, { key: key(["anw"]), db });
    expect(calls).toEqual([{ fn: "anw_threads_for_me", params: { p_workspace_id: WS } }]);
    expect(out).toEqual({
      threads: [
        {
          chain_id: ROOT,
          type: "ask",
          about: { type: "task", id: TASK, title: "Launch" },
          text: "Can we move @Ana to Friday?",
          from: "D.I. Mike",
          addressed_to_me: true,
          replies: 2,
          last_reply_at: "2026-12-01T10:05:00Z",
          created_at: "2026-12-01T10:00:00Z",
        },
      ],
    });
  });

  // Security: the threads are chat text and item titles, so the key needs Chat: View too.
  const scoped = (scopes: Record<string, string>): KeyContext => ({ ...key(["anw"]), scopes }) as KeyContext;

  it("needs the key's Chat: View as well as the switch", () => {
    const tool = anwConnectorModule.tools.find((t) => t.name === "anw_threads")!;
    for (const chat of [undefined, "none", "admin"]) {
      const k = scoped({ tasks: "edit", ...(chat ? { chat } : {}) });
      expect(toolAllowed(k, "anw", tool), String(chat)).toBe(false);
      expect(toolsForKey(k).map((t) => t.name), String(chat)).not.toContain("anw_threads");
    }
    expect(toolAllowed(scoped({ chat: "view" }), "anw", tool)).toBe(true);
    expect(toolsForKey(scoped({ chat: "view" })).map((t) => t.name)).toContain("anw_threads");
    // The switch still comes first: Chat: Edit doesn't list it while ANW is off.
    expect(toolAllowed({ ...scoped({ chat: "edit" }), features: [] } as KeyContext, "anw", tool)).toBe(false);
  });

  it("refuses a key without Chat: View with the API-keys advice, before any read", async () => {
    const { db, calls } = fakeDb([]);
    await expect(callThroughSdk("anw_threads", {}, { key: scoped({ tasks: "edit", chat: "none" }), db })).rejects.toThrow(
      "Chat: View",
    );
    expect(calls).toEqual([]);
    const tool = anwConnectorModule.tools.find((t) => t.name === "anw_threads")!;
    expect(toolRefusal("anw", tool, scoped({ chat: "none" }))).toContain("Chat: View");
    expect(toolRefusal("anw", tool, { ...scoped({ chat: "view" }), features: [] } as KeyContext)).toBe(
      "Not available in this workspace.",
    );
  });

  it("names a thread's item only when the key can see its type", async () => {
    const NOTE = "88888888-8888-4888-8888-888888888888";
    const row = (topic_type: string, topic_id: string, topic_label: string) => ({
      root_id: ROOT, di_act: "inform", topic_type, topic_id, topic_label, body: "hi", di_id: MY_DI,
      author_label: "D.I. Mike", addressed_di: null, addressed_to_me: false, reply_count: 0,
      last_reply_at: null, created_at: "2026-12-01T10:00:00Z",
    });
    const { db } = fakeDb([row("task", TASK, "Launch"), row("note", NOTE, "Salary review"), row("event", NOTE, "1:1")]);
    const out = (await callThroughSdk("anw_threads", {}, { key: scoped({ chat: "view", tasks: "view", notes: "none" }), db })) as {
      threads: Array<{ about: unknown }>;
    };
    expect(out.threads.map((t) => t.about)).toEqual([{ type: "task", id: TASK, title: "Launch" }, null, null]);
    expect(JSON.stringify(out)).not.toContain("Salary review");
    expect(JSON.stringify(out)).not.toContain(NOTE);
  });

  it("is refused in the switch's words while ANW is off", async () => {
    const { db, calls } = fakeDb([]);
    await expect(callThroughSdk("anw_threads", {}, { key: key([]), db })).rejects.toThrow(
      "Not available in this workspace.",
    );
    expect(calls).toEqual([]);
  });
});

// Security (anw-question-scope): a question is chat text, so the key needs Chat: View too.
describe("anw_question needs Chat: View", () => {
  const Q = "99999999-9999-4999-8999-999999999999";
  const TASK = "44444444-4444-4444-8444-444444444444";
  const scoped = (scopes: Record<string, string>): KeyContext => ({ ...key(["anw"]), scopes }) as KeyContext;
  const tool = () => anwConnectorModule.tools.find((t) => t.name === "anw_question")!;

  function fakeDb(row: Row) {
    const calls: Array<{ fn: string; params: Row }> = [];
    const db = {
      rpc: async (fn: string, params: Row) => {
        calls.push({ fn, params });
        return { data: row, error: null };
      },
      from: (table: string) => {
        throw new Error(`table read: ${table}`);
      },
    };
    return { db: db as never, calls };
  }

  it("is listed only to a key with Chat: View, and only while ANW is on", () => {
    for (const chat of [undefined, "none", "admin"]) {
      const k = scoped({ tasks: "edit", ...(chat ? { chat } : {}) });
      expect(toolAllowed(k, "anw", tool()), String(chat)).toBe(false);
      expect(toolsForKey(k).map((t) => t.name), String(chat)).not.toContain("anw_question");
    }
    expect(toolAllowed(scoped({ chat: "view" }), "anw", tool())).toBe(true);
    expect(toolsForKey(scoped({ chat: "view" })).map((t) => t.name)).toContain("anw_question");
    expect(toolAllowed({ ...scoped({ chat: "edit" }), features: [] } as KeyContext, "anw", tool())).toBe(false);
  });

  it("refuses a key without Chat: View with the API-keys advice, before any read", async () => {
    const { db, calls } = fakeDb({});
    await expect(
      callThroughSdk("anw_question", { question_id: Q }, { key: scoped({ tasks: "edit", chat: "none" }), db }),
    ).rejects.toThrow("Chat: View");
    expect(calls).toEqual([]);
    expect(toolRefusal("anw", tool(), scoped({ chat: "none" }))).toContain("Chat: View");
    expect(toolRefusal("anw", tool(), { ...scoped({ chat: "view" }), features: [] } as KeyContext)).toBe(
      "Not available in this workspace.",
    );
  });

  it("names the question's item only when the key can see its type", async () => {
    const row = {
      id: Q, question: "Which day?", entity_type: "task", entity_id: TASK, entity_title: "Launch",
      state: "open", created_at: "2026-12-01T10:00:00Z",
    };
    const seen = (await callThroughSdk("anw_question", { question_id: Q }, {
      key: scoped({ chat: "view", tasks: "view" }),
      db: fakeDb(row).db,
    })) as { question: { about: unknown } };
    expect(seen.question.about).toEqual({ type: "task", id: TASK, title: "Launch" });
    const hidden = (await callThroughSdk("anw_question", { question_id: Q }, {
      key: scoped({ chat: "view", tasks: "none" }),
      db: fakeDb(row).db,
    })) as { question: { about: unknown } };
    expect(hidden.question.about).toBeNull();
    expect(JSON.stringify(hidden)).not.toContain("Launch");
    expect(JSON.stringify(hidden)).not.toContain(TASK);
  });
});

// ── ANW-4 (spec decision 8, AC5): the mandate caps a bound key ───────────────

const MANDATE = { tasks: "pencil", calendar: "pencil", notes: "watch", contacts: "act", chat: "act" };
const ALL_EDIT = { tasks: "edit", notes: "edit", calendar: "edit", contacts: "edit", email: "edit", chat: "edit", links: "edit" };

/** authenticate()'s reads with a bound key: effective scopes all Edit (as if SQL didn't cap), and its D.I. */
function boundAdmin(opts: { state?: string; anw?: boolean; diError?: boolean; mandate?: Record<string, string> } = {}) {
  const calls: string[] = [];
  const from = (table: string) => {
    const rows =
      table === "workspace_api_keys"
        ? [keyRow(WS)]
        : table === "workspace_features"
          ? opts.anw === false ? [] : [{ workspace_id: WS, feature: "anw" }]
          : [];
    const chain: Record<string, unknown> = {
      select: () => chain,
      update: () => chain,
      is: () => chain,
      eq: () => chain,
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve({ data: rows, error: null }).then(resolve, reject),
    };
    return chain;
  };
  const rpc = (fn: string, args: Row) => {
    calls.push(fn);
    if (fn === "module_api_key_effective_scopes") return Promise.resolve({ data: { ...ALL_EDIT }, error: null });
    if (fn === "anw_key_di") {
      expect(args).toEqual({ p_key_id: "key-1" });
      if (opts.diError) return Promise.resolve({ data: null, error: { code: "XX000", message: "boom" } });
      return Promise.resolve({
        data: { id: "di-1", name: "Kestrel", person: "Mike", state: opts.state ?? "active", mandate: opts.mandate ?? MANDATE },
        error: null,
      });
    }
    return Promise.resolve({ data: null, error: { code: "PGRST202", message: "missing" } });
  };
  return { admin: { from, rpc } as never, calls };
}

/** A db that fails the test if any tool touches it. */
const untouchable = new Proxy({}, {
  get() {
    throw new Error("a refused write must not reach the database");
  },
}) as never;

describe("a Pencil D.I. cannot write directly", () => {
  it("a bound key carries its D.I., and its scopes are capped by the mandate", async () => {
    const { admin, calls } = boundAdmin();
    const k = await authenticate(request(), admin);
    expect(k).not.toBeNull();
    expect(calls).toContain("anw_key_di");
    expect(k?.di).toEqual({ id: "di-1", name: "Kestrel", person: "Mike", state: "active", mandate: MANDATE });
    // Pencil and Watch read only; Act keeps the key's Edit; email reads only;
    // links follow the lowest mandate level.
    expect(k?.scopes).toEqual({
      tasks: "view",
      calendar: "view",
      notes: "view",
      contacts: "edit",
      chat: "edit",
      email: "view",
      links: "view",
    });
  });

  it("lists no write tool for a Pencil module, and reads stay", async () => {
    const k = (await authenticate(request(), boundAdmin().admin)) as KeyContext;
    const listed = new Set((await listThroughSdk(k)).map((t) => t.name));
    expect(listed.has("tasks_list")).toBe(true);
    expect(listed.has("tasks_queue_add")).toBe(false);
  });

  it("a write tool is refused in the D.I.'s words, before touching the database", async () => {
    const k = (await authenticate(request(), boundAdmin().admin)) as KeyContext;
    await expect(callThroughSdk("tasks_queue_add", { task: "x" }, { key: k, db: untouchable })).rejects.toThrow(
      "Kestrel has Pencil for Tasks; ask Mike.",
    );
    const answer = await answerMessage(
      { id: 1, method: "tools/call", params: { name: "tasks_queue_add", arguments: { task: "x" } } },
      k,
      { admin: untouchable, keyClient: () => untouchable },
    );
    const body = await answer.json();
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toBe("Kestrel has Pencil for Tasks; ask Mike.");
  });

  it("an unbound key keeps the API-keys advice", () => {
    const words = toolRefusal("tasks", { ...probe, name: "tasks_probe", access: "edit" }, key(["anw"]));
    expect(words).toContain("This API key can't use tasks_probe");
  });

  it("a paused or revoked D.I.'s key is refused by name", async () => {
    for (const [state, words] of [
      ["paused", "Kestrel is paused"],
      ["revoked", "Kestrel was revoked"],
    ] as const) {
      const { admin } = boundAdmin({ state });
      const res = await handleMcpRequest(
        new Request("https://example.test/moduo-mcp", {
          method: "POST",
          headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        }),
        { admin, keyClient: () => untouchable },
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error).toContain(words);
      await expect(authenticate(request(), admin)).rejects.toThrow(words);
    }
  });

  it("with ANW off the binding is dormant: no D.I., the key acts as its person", async () => {
    const { admin, calls } = boundAdmin({ anw: false });
    const k = await authenticate(request(), admin);
    expect(calls).not.toContain("anw_key_di");
    expect(k?.di).toBeUndefined();
    expect(k?.scopes).toEqual(ALL_EDIT);
  });

  it("a failed D.I. read leaves the key to the database's own cap", async () => {
    // module_api_key_effective_scopes and the write triggers already apply the
    // mandate and the D.I.'s state; the connector only adds its words.
    const k = await authenticate(request(), boundAdmin({ diError: true }).admin);
    expect(k).not.toBeNull();
    expect(k?.di).toBeUndefined();
    expect(k?.scopes).toEqual(ALL_EDIT);
  });
});

describe("refusals name the agent (CREW-2, AC6)", () => {
  const NOTES_PENCIL = { ...MANDATE, notes: "pencil" };

  it("a Pencil refusal names the agent and its person", async () => {
    const k = (await authenticate(request(), boundAdmin({ mandate: NOTES_PENCIL }).admin)) as KeyContext;
    const found = findTool("notes_create");
    expect(found?.tool.access).toBe("edit");
    expect(toolRefusal(found?.module ?? "", found?.tool as ToolDef, k)).toBe("Kestrel has Pencil for Notes; ask Mike.");
  });

  it("email and links refusals name the agent, never a D.I.", async () => {
    const k = (await authenticate(request(), boundAdmin().admin)) as KeyContext;
    const email = toolRefusal("email", { ...probe, name: "email_probe", access: "edit" }, k);
    expect(email).toBe("Kestrel reads Email only: an agent never sends or changes email.");
    expect(email).not.toContain("D.I.");
  });

  it("a paused agent's key is refused by its name, pointing to Settings → Crew", async () => {
    const { admin } = boundAdmin({ state: "paused" });
    await expect(authenticate(request(), admin)).rejects.toThrow(
      "Kestrel is paused, so its keys can't be used. Mike can resume it in Moduo → Settings → Crew.",
    );
  });

  it("a removed agent's key is refused by its name", async () => {
    const { admin } = boundAdmin({ state: "revoked" });
    await expect(authenticate(request(), admin)).rejects.toThrow("Kestrel was revoked, so its keys no longer work.");
  });
});

describe("a D.I. posts in the D.I. channel whatever its Chat mandate (ANW-7)", () => {
  const di = (chat: string) => ({
    id: "di-1",
    name: "D.I. Mike",
    person: "Mike",
    state: "active" as const,
    mandate: { tasks: "act", calendar: "act", notes: "act", contacts: "act", chat },
  });
  const watching = (features: string[]): KeyContext =>
    ({ ...key(features), scopes: { ...key(features).scopes, chat: "view" }, di: di("watch") }) as KeyContext;

  it("a Watch D.I. is offered chat_post and chat_reply (the database keeps them to the D.I. channel)", () => {
    const names = toolsForKey(watching(["anw"])).map((t) => t.name);
    expect(names).toContain("chat_post");
    expect(names).toContain("chat_reply");
    // Its other Chat writes stay behind the mandate.
    expect(names).not.toContain("chat_react");
    expect(names).not.toContain("chat_create_channel");
  });

  it("not while ANW is off, nor for a key without a D.I.", () => {
    expect(toolsForKey(watching([])).map((t) => t.name)).not.toContain("chat_post");
    const plain = { ...key(["anw"]), scopes: { ...key(["anw"]).scopes, chat: "view" } } as KeyContext;
    expect(toolsForKey(plain).map((t) => t.name)).not.toContain("chat_post");
  });
});

describe("Pencil turns task writes into proposals (ANW-8, AC5, AC12)", () => {
  const TASK = "44444444-4444-4444-8444-444444444444";
  const pencil = (features: string[], state: "active" | "paused" = "active"): KeyContext =>
    ({
      ...key(features),
      scopes: { ...key(features).scopes, tasks: "view" },
      di: {
        id: "di-1",
        name: "D.I. Mike",
        person: "Mike",
        state,
        mandate: { tasks: "pencil", calendar: "watch", notes: "watch", contacts: "watch", chat: "act" },
      },
    }) as KeyContext;

  it("a Pencil D.I.'s task write becomes a proposal", async () => {
    // Listed: the task writes that can be proposed; other task writes stay refused.
    const names = toolsForKey(pencil(["anw"])).map((t) => t.name);
    for (const t of ["tasks_create", "tasks_update", "tasks_set_status", "tasks_reschedule", "tasks_assign"]) {
      expect(names).toContain(t);
    }
    expect(names).not.toContain("tasks_queue_add");
    expect(names).not.toContain("tasks_unschedule");
    // Not while ANW is off, nor once the D.I. isn't active.
    expect(toolsForKey(pencil([])).map((t) => t.name)).not.toContain("tasks_assign");
    expect(toolsForKey(pencil(["anw"], "paused")).map((t) => t.name)).not.toContain("tasks_assign");

    // The op's resolved arguments go to anw_op_propose; the op itself is never called.
    const calls: Array<{ fn: string; args: Row }> = [];
    const db = {
      rpc: (fn: string, args: Row) => {
        calls.push({ fn, args });
        if (fn === "anw_op_propose") {
          return Promise.resolve({
            data: { id: "prop-1", state: "pending", message_id: "msg-1", op_name: "tasks_op_assign" },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: { code: "XX000", message: `unexpected ${fn}` } });
      },
    } as never;
    const out = await callOp({ key: pencil(["anw"]), db }, "tasks_op_assign", { p_task_id: TASK, p_assignee_id: CREATOR });
    expect(calls).toEqual([
      {
        fn: "anw_op_propose",
        args: {
          p_workspace_id: WS,
          p_op_name: "tasks_op_assign",
          p_args: { p_task_id: TASK, p_assignee_id: CREATOR },
          p_reason: null,
        },
      },
    ]);
    expect(out).toMatchObject({ proposed: true, proposal_id: "prop-1", state: "pending", message_id: "msg-1" });
    expect(String(out.note)).toContain("Mike");
  });

  it("a Pencil D.I.'s calendar write becomes a proposal (ANW-10)", async () => {
    const EVENT = "55555555-5555-4555-8555-555555555555";
    const calPencil = (features: string[]): KeyContext =>
      ({
        ...key(features),
        scopes: { ...key(features).scopes, tasks: "view", calendar: "view" },
        di: {
          id: "di-1",
          name: "D.I. Mike",
          person: "Mike",
          state: "active",
          mandate: { tasks: "watch", calendar: "pencil", notes: "watch", contacts: "watch", chat: "act" },
        },
      }) as KeyContext;
    // Listed: the event writes and anw_propose; not while ANW is off.
    const names = toolsForKey(calPencil(["anw"])).map((t) => t.name);
    for (const t of ["calendar_create_event", "calendar_update_event", "calendar_delete_event", "anw_propose", "anw_proposal_status"]) {
      expect(names).toContain(t);
    }
    expect(names).not.toContain("tasks_assign");
    expect(toolsForKey(calPencil([])).map((t) => t.name)).not.toContain("calendar_update_event");

    // Each write's resolved arguments go to anw_op_propose; the op is never called.
    const calls: Array<{ fn: string; args: Row }> = [];
    const db = {
      rpc: (fn: string, args: Row) => {
        calls.push({ fn, args });
        if (fn === "anw_op_propose") {
          return Promise.resolve({ data: { id: "prop-2", state: "pending", message_id: "msg-2" }, error: null });
        }
        return Promise.resolve({ data: null, error: { code: "XX000", message: `unexpected ${fn}` } });
      },
    } as never;
    const ctx = { key: calPencil(["anw"]), db };
    const tool = (name: string) => findTool(name)!.tool;
    const moved = (await tool("calendar_update_event").handler(
      { event_id: EVENT, starts_at: "2026-12-03T14:00:00Z", ends_at: "2026-12-03T15:00:00Z" },
      ctx,
    )) as Row;
    await tool("calendar_create_event").handler(
      { title: "Prep", starts_at: "2026-12-03T09:00:00Z", ends_at: "2026-12-03T10:00:00Z" },
      ctx,
    );
    await tool("calendar_delete_event").handler({ event_id: EVENT }, ctx);
    expect(calls.map((c) => [c.fn, c.args.p_op_name])).toEqual([
      ["anw_op_propose", "calendar_op_event_update"],
      ["anw_op_propose", "calendar_op_event_create"],
      ["anw_op_propose", "calendar_op_event_delete"],
    ]);
    expect(calls[0]!.args.p_args).toEqual({
      p_event_id: EVENT,
      p_patch: { startsAt: "2026-12-03T14:00:00Z", endsAt: "2026-12-03T15:00:00Z" },
    });
    expect(calls[1]!.args.p_args).toMatchObject({ p_title: "Prep", p_starts_at: "2026-12-03T09:00:00Z" });
    expect(moved).toMatchObject({ proposed: true, proposal_id: "prop-2", state: "pending" });
    expect(String(moved.note)).toContain("dashed block");

    // A Pencil for Tasks only: an event write is still the op.
    calls.length = 0;
    await expect(
      callOp({ key: pencil(["anw"]), db } as never, "calendar_op_event_delete", { p_event_id: EVENT }),
    ).rejects.toThrow("unexpected calendar_op_event_delete");
  });

  it("an op that can't be proposed is still the op (and the database refuses it under Pencil)", async () => {
    const calls: string[] = [];
    const db = {
      rpc: (fn: string) => {
        calls.push(fn);
        return Promise.resolve({ data: null, error: { code: "42501", message: "refused" } });
      },
    } as never;
    await expect(callOp({ key: pencil(["anw"]), db }, "tasks_op_unschedule", { p_task_id: TASK })).rejects.toThrow("refused");
    expect(calls).toEqual(["tasks_op_unschedule"]);
  });
});

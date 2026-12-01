// ANW-15 (specs/anw-v1.md decision 21; AC21, AC22): the connector's half of
// wakes. anw_wakes_pending lists what waits for the calling D.I. (the server
// checks the key: anw_wakes.test.sql), and a D.I.'s run names its wake in the
// x-moduo-wake-id header, which the connector passes on to Postgres for a D.I.
// key only: its key calls are then attributed to the asker under May act and
// read only what every asker can see.

import { describe, expect, it, rs } from "@rstest/core";

// tasks.ts pulls rrule from esm.sh, which only Deno can load; nothing here uses it.
rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

import { TOOL_ARG_SCHEMAS } from "../_shared/contracts/mcp-tool-args.ts";
import { anwConnectorModule } from "./modules/anw.ts";
import { type KeyContext, toolsForKey } from "./registry.ts";
import { handleMcpRequest, runWakeId } from "./server.ts";
import { callThroughSdk } from "./through-sdk.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const CREATOR = "33333333-3333-4333-8333-333333333333";
const WAKE = "66666666-6666-4666-8666-666666666666";
const SECRET = `moduo_sk_${"ab".repeat(24)}`;
const ALL_EDIT = { tasks: "edit", notes: "edit", calendar: "edit", contacts: "edit", email: "edit", chat: "edit", links: "edit" };
const DI = { id: "di-1", name: "D.I. Mike", person: "Mike", state: "active" as const, mandate: { tasks: "act", calendar: "act", notes: "act", contacts: "act", chat: "act" } };

type Row = Record<string, unknown>;

const key = (bound: boolean): KeyContext => ({
  id: "key-1",
  workspaceId: WS,
  name: "Claude",
  createdBy: CREATOR,
  scopes: { ...ALL_EDIT },
  features: ["anw"],
  ...(bound ? { di: DI } : {}),
});

/** authenticate()'s reads: a live key in an ANW workspace, bound to a D.I. or not. */
function admin(bound: boolean) {
  const from = (table: string) => {
    const rows =
      table === "workspace_api_keys"
        ? [{ id: "key-1", workspace_id: WS, name: "Claude", scopes: ALL_EDIT, created_by: CREATOR, revoked_at: null, expires_at: null, last_used_at: new Date().toISOString() }]
        : table === "workspace_features"
          ? [{ workspace_id: WS, feature: "anw" }]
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
  const rpc = (fn: string) => {
    if (fn === "module_api_key_effective_scopes") return Promise.resolve({ data: { ...ALL_EDIT }, error: null });
    if (fn === "anw_key_di") return Promise.resolve({ data: bound ? DI : null, error: null });
    return Promise.resolve({ data: null, error: { code: "PGRST202", message: "missing" } });
  };
  return { from, rpc } as never;
}

/** A key client that records its wake and answers anw_wakes_pending. */
function recordingDb() {
  const calls: { fn: string; args: Row }[] = [];
  const db = {
    rpc: (fn: string, args: Row) => {
      calls.push({ fn, args });
      return Promise.resolve({ data: [{ id: WAKE, reason: "mention", messages: [] }], error: null });
    },
  } as never;
  return { db, calls };
}

function call(headers: Record<string, string>) {
  return new Request("https://example.test/moduo-mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anw_wakes_pending", arguments: {} } }),
  });
}

describe("anw_wakes_pending (ANW-15)", () => {
  const tool = () => anwConnectorModule.tools.find((t) => t.name === "anw_wakes_pending");

  it("is an ANW read with an argument parser, and says how a run names its wake", () => {
    expect(tool()).toBeDefined();
    expect(tool()?.hints).toBe("read");
    expect(tool()?.access).toBe("view");
    // The server checks only the switch and the D.I.'s key: no module scope.
    expect(tool()?.keyNeeds ?? []).toEqual([]);
    expect(TOOL_ARG_SCHEMAS.anw_wakes_pending).toBeDefined();
    expect(tool()?.description).toContain("x-moduo-wake-id");
    expect(toolsForKey(key(true)).map((t) => t.name)).toContain("anw_wakes_pending");
    expect(toolsForKey({ ...key(true), features: [] }).map((t) => t.name)).not.toContain("anw_wakes_pending");
  });

  it("reads the wakes through anw_wakes_pending for a D.I.'s key", async () => {
    const { db, calls } = recordingDb();
    const out = (await callThroughSdk("anw_wakes_pending", {}, { key: key(true), db })) as { wakes: Row[] };
    expect(calls).toEqual([{ fn: "anw_wakes_pending", args: { p_workspace_id: WS } }]);
    expect(out.wakes).toEqual([{ id: WAKE, reason: "mention", messages: [] }]);
  });

  it("refuses a key that isn't a D.I.'s, in the server's words, before the database", async () => {
    const untouchable = new Proxy({}, { get() { throw new Error("must not reach the database"); } }) as never;
    await expect(callThroughSdk("anw_wakes_pending", {}, { key: key(false), db: untouchable })).rejects.toThrow(
      "Only a D.I.'s key reads its wakes.",
    );
  });
});

describe("x-moduo-wake-id (ANW-15, AC22)", () => {
  it("is passed on only for a D.I.'s key and only as a uuid", () => {
    const h = (v: string) => new Headers({ "x-moduo-wake-id": v });
    expect(runWakeId(h(WAKE), key(true))).toBe(WAKE);
    expect(runWakeId(h(WAKE.toUpperCase()), key(true))).toBe(WAKE);
    expect(runWakeId(h(WAKE), key(false))).toBeUndefined();
    expect(runWakeId(h("not-a-uuid"), key(true))).toBeUndefined();
    expect(runWakeId(h(`${WAKE}, ${WAKE}`), key(true))).toBeUndefined();
    expect(runWakeId(new Headers(), key(true))).toBeUndefined();
  });

  it("a D.I. run's tool calls carry its wake to the key's client", async () => {
    const seen: { keyId: string; wakeId?: string }[] = [];
    const { db } = recordingDb();
    const res = await handleMcpRequest(call({ "x-moduo-wake-id": WAKE }), {
      admin: admin(true),
      keyClient: (keyId, wakeId) => {
        seen.push({ keyId, wakeId });
        return db;
      },
    });
    expect((await res.json()).result.isError).toBeUndefined();
    expect(seen).toEqual([{ keyId: "key-1", wakeId: WAKE }]);
  });

  it("an unbound key's header is ignored", async () => {
    const seen: { keyId: string; wakeId?: string }[] = [];
    const { db } = recordingDb();
    await handleMcpRequest(
      new Request("https://example.test/moduo-mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json", "x-moduo-wake-id": WAKE },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anw_threads", arguments: {} } }),
      }),
      {
        admin: admin(false),
        keyClient: (keyId, wakeId) => {
          seen.push({ keyId, wakeId });
          return db;
        },
      },
    );
    expect(seen).toEqual([{ keyId: "key-1", wakeId: undefined }]);
  });
});

describe("mail in a run for someone else's request (ANW-15, AC22)", () => {
  function narrowedDb(narrowed: boolean) {
    const calls: string[] = [];
    const db = {
      rpc: (fn: string) => {
        calls.push(fn);
        return Promise.resolve({ data: fn === "anw_run_narrowed" ? narrowed : null, error: null });
      },
      from: (table: string) => {
        calls.push(`from ${table}`);
        throw new Error("mail must not be read");
      },
    } as never;
    return { db, calls };
  }

  it("a D.I.'s mail tools refuse while its run answers someone else, before reading mail", async () => {
    const { db, calls } = narrowedDb(true);
    await expect(callThroughSdk("email_list", {}, { key: key(true), db })).rejects.toThrow(
      "D.I. Mike doesn't read Mike's mail for someone else's request.",
    );
    expect(calls).toEqual(["anw_run_narrowed"]);
  });

  it("outside such a run, and for an unbound key, mail reads as before", async () => {
    const bound = narrowedDb(false);
    await expect(callThroughSdk("email_list", {}, { key: key(true), db: bound.db })).rejects.toThrow(
      "mail must not be read",
    );
    expect(bound.calls).toEqual(["anw_run_narrowed", "from email_refs"]);
    const unbound = narrowedDb(true);
    await expect(callThroughSdk("email_list", {}, { key: key(false), db: unbound.db })).rejects.toThrow(
      "mail must not be read",
    );
    expect(unbound.calls).toEqual(["from email_refs"]);
  });
});

// ANW-1 (specs/anw-v1.md decision 4): the connector hides ANW tools. A key's
// context carries its workspace's features, loaded in liveKey; the ANW module
// lists and serves its tools only to a key whose workspace has 'anw' on.

import { describe, expect, it, rs } from "@rstest/core";

// tasks.ts pulls rrule from esm.sh, which only Deno can load; nothing here uses it.
rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

import { anwConnectorModule } from "./modules/anw.ts";
import { connectorModules, type KeyContext, type ToolDef, toolAllowed, toolsForKey } from "./registry.ts";
import { authenticate } from "./server.ts";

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

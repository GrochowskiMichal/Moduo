// ANW-1 (specs/anw-v1.md decision 2): the operator command that turns ANW on
// or off for one workspace. It writes exactly the one workspace_features row,
// asks first (rule 11), and never touches any other ANW data.

import { describe, expect, it } from "bun:test";

import { switchAnw } from "./enable";

const WS = "11111111-2222-4333-8444-555555555555";

type Call = { table?: string; fn?: string; op: string; args: unknown[] };

/** A stand-in for the service-role supabase-js client that records every call. */
function fakeClient(
  opts: { workspace?: { id: string; name: string } | null; hook?: "ok" | "missing" } = {},
) {
  const calls: Call[] = [];
  const workspace = opts.workspace === undefined ? { id: WS, name: "Moduo team" } : opts.workspace;
  const builder = (table: string) => {
    const chain: Record<string, unknown> = {};
    const record =
      (op: string) =>
      (...args: unknown[]) => {
        calls.push({ table, op, args });
        return chain;
      };
    for (const op of [
      "select",
      "eq",
      "is",
      "in",
      "neq",
      "match",
      "filter",
      "limit",
      "order",
      "upsert",
      "insert",
      "update",
      "delete",
    ]) {
      chain[op] = record(op);
    }
    const answer = () =>
      table === "workspaces" ? { data: workspace, error: null } : { data: null, error: null };
    chain.maybeSingle = () => {
      calls.push({ table, op: "maybeSingle", args: [] });
      return Promise.resolve(answer());
    };
    chain.single = () => {
      calls.push({ table, op: "single", args: [] });
      return Promise.resolve(answer());
    };
    // eslint-disable-next-line unicorn/no-thenable -- a fake supabase-js query builder is awaited like the real one
    chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(answer()).then(resolve, reject);
    return chain;
  };
  const client = {
    from: (table: string) => builder(table),
    rpc: (fn: string, args: unknown) => {
      calls.push({ fn, op: "rpc", args: [args] });
      if (fn === "anw__enable_workspace" && (opts.hook ?? "missing") === "missing") {
        return Promise.resolve({
          data: null,
          error: {
            code: "PGRST202",
            message: "Could not find the function public.anw__enable_workspace",
          },
        });
      }
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { client, calls };
}

const WRITES = new Set(["upsert", "insert", "update", "delete"]);
const writesOf = (calls: Call[]) => calls.filter((c) => WRITES.has(c.op));
const rowsOf = (call: Call) => {
  const value = call.args[0];
  return (Array.isArray(value) ? value : [value]) as Record<string, unknown>[];
};
const filtersAfter = (calls: Call[], write: Call) =>
  calls
    .slice(calls.indexOf(write) + 1)
    .filter((c) => c.table === write.table && c.op === "eq")
    .map((c) => c.args as [string, unknown]);

describe("switchAnw", () => {
  it("enable and disable write one row and keep data", async () => {
    const on = fakeClient();
    const enabled = await switchAnw({
      client: on.client as never,
      workspaceId: WS,
      on: true,
      confirm: async () => true,
    });
    expect(enabled).toBe("enabled");
    const enableWrites = writesOf(on.calls);
    expect(enableWrites).toHaveLength(1);
    expect(enableWrites[0].table).toBe("workspace_features");
    expect(enableWrites[0].op === "upsert" || enableWrites[0].op === "insert").toBe(true);
    const rows = rowsOf(enableWrites[0]);
    expect(rows).toHaveLength(1);
    expect(rows[0].workspace_id).toBe(WS);
    expect(rows[0].feature).toBe("anw");

    const off = fakeClient();
    const disabled = await switchAnw({
      client: off.client as never,
      workspaceId: WS,
      on: false,
      confirm: async () => true,
    });
    expect(disabled).toBe("disabled");
    const disableWrites = writesOf(off.calls);
    // One delete, of the switch row only: scoped to this workspace and to 'anw'.
    expect(disableWrites).toHaveLength(1);
    expect(disableWrites[0].table).toBe("workspace_features");
    expect(disableWrites[0].op).toBe("delete");
    const filters = filtersAfter(off.calls, disableWrites[0]);
    expect(filters).toContainEqual(["workspace_id", WS]);
    expect(filters).toContainEqual(["feature", "anw"]);
    // Turning off runs no hook and touches nothing else.
    expect(off.calls.filter((c) => c.op === "rpc")).toEqual([]);
  });

  it("enabling runs the enable hook for the workspace, and goes on without it until it exists", async () => {
    const missing = fakeClient({ hook: "missing" });
    expect(
      await switchAnw({
        client: missing.client as never,
        workspaceId: WS,
        on: true,
        confirm: async () => true,
      }),
    ).toBe("enabled");
    expect(missing.calls.filter((c) => c.op === "rpc")).toEqual([
      { fn: "anw__enable_workspace", op: "rpc", args: [{ p_workspace_id: WS }] },
    ]);

    const present = fakeClient({ hook: "ok" });
    expect(
      await switchAnw({
        client: present.client as never,
        workspaceId: WS,
        on: true,
        confirm: async () => true,
      }),
    ).toBe("enabled");
    // The row is written before the hook runs.
    const write = present.calls.findIndex((c) => c.op === "upsert" || c.op === "insert");
    const hook = present.calls.findIndex((c) => c.op === "rpc");
    expect(write).toBeGreaterThanOrEqual(0);
    expect(hook).toBeGreaterThan(write);
  });

  it("asks first, naming the workspace, and writes nothing when the answer is no", async () => {
    const { client, calls } = fakeClient();
    const asked: string[] = [];
    const result = await switchAnw({
      client: client as never,
      workspaceId: WS,
      on: true,
      confirm: async (question) => {
        asked.push(question);
        return false;
      },
    });
    expect(result).toBe("cancelled");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Moduo team");
    expect(asked[0]).toContain(WS);
    expect(writesOf(calls)).toEqual([]);
    expect(calls.filter((c) => c.op === "rpc")).toEqual([]);
  });

  it("refuses a malformed id or an unknown workspace before asking or writing", async () => {
    const bad = fakeClient();
    let asked = 0;
    const confirm = async () => {
      asked++;
      return true;
    };
    await expect(
      switchAnw({ client: bad.client as never, workspaceId: "not-a-uuid", on: true, confirm }),
    ).rejects.toThrow();
    expect(bad.calls).toEqual([]);

    const unknown = fakeClient({ workspace: null });
    await expect(
      switchAnw({ client: unknown.client as never, workspaceId: WS, on: true, confirm }),
    ).rejects.toThrow(/workspace/i);
    expect(writesOf(unknown.calls)).toEqual([]);
    expect(asked).toBe(0);
  });
});

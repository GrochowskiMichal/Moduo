// ANW-5 (specs/anw-v1.md decision 9): the lease tools call the lease RPCs for
// the key's workspace and pass the server's refusals through in its words.

import { describe, expect, it, rs } from "@rstest/core";

// task-ref.ts reaches tasks.ts helpers that pull rrule from esm.sh (Deno only).
rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

import type { KeyContext, ToolContext } from "../registry.ts";
import { anwConnectorModule } from "./anw.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const TASK = "44444444-4444-4444-8444-444444444444";

function ctxWith(answer: (fn: string, args: Record<string, unknown>) => { data: unknown; error: unknown }) {
  const calls: [string, Record<string, unknown>][] = [];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push([fn, args]);
      return answer(fn, args);
    },
  };
  const ctx = { key: { workspaceId: WS, features: ["anw"] } as unknown as KeyContext, db } as unknown as ToolContext;
  return { ctx, calls };
}

const tool = (name: string) => anwConnectorModule.tools.find((t) => t.name === name)!;
const lease = { entity_type: "task", entity_id: TASK, expires_at: "2030-01-01T10:15:00Z", taken_at: "t", renewed_at: "r", di_id: "x" };

describe("anw lease tools", () => {
  it("lists the D.I.'s leases for the key's workspace", async () => {
    const { ctx, calls } = ctxWith(() => ({ data: [lease], error: null }));
    const out = (await tool("anw_leases").handler({}, ctx)) as any;
    expect(calls).toEqual([["anw_my_leases", { p_workspace_id: WS }]]);
    expect(out.leases).toEqual([{ item: { type: "task", id: TASK }, expires_at: lease.expires_at, taken_at: "t", renewed_at: "r" }]);
  });

  it("heartbeats and releases one item", async () => {
    const { ctx, calls } = ctxWith((fn) => ({ data: fn === "anw_op_lease_release" ? true : lease, error: null }));
    const beat = (await tool("anw_lease_heartbeat").handler({ item_type: "task", item_id: TASK }, ctx)) as any;
    expect(beat.expires_at).toBe(lease.expires_at);
    const rel = (await tool("anw_lease_release").handler({ item_type: "event", item_id: TASK }, ctx)) as any;
    expect(rel).toEqual({ item: { type: "event", id: TASK }, released: true });
    expect(calls).toEqual([
      ["anw_op_lease_heartbeat", { p_workspace_id: WS, p_entity_type: "task", p_entity_id: TASK }],
      ["anw_op_lease_release", { p_workspace_id: WS, p_entity_type: "event", p_entity_id: TASK }],
    ]);
  });

  it("refuses an unknown item type before calling the server", async () => {
    const { ctx, calls } = ctxWith(() => ({ data: null, error: null }));
    await expect(tool("anw_lease_release").handler({ item_type: "note", item_id: TASK }, ctx)).rejects.toThrow(
      "item_type must be one of: task, event.",
    );
    expect(calls).toEqual([]);
  });

  it("passes the holder refusal through in the server's words", async () => {
    const msg = "Held by D.I. Mike until 10:15 UTC.";
    const { ctx } = ctxWith(() => ({ data: null, error: { code: "55P03", message: msg } }));
    await expect(tool("anw_lease_heartbeat").handler({ item_type: "event", item_id: TASK }, ctx)).rejects.toThrow(msg);
  });
});

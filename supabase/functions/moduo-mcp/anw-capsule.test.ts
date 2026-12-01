// ANW-13 (specs/anw-v1.md decision 16, AC19): the anw_capsule tool. The
// ranking, access and budget live in the SQL function (anw_capsule.test.sql);
// the tool passes the key's workspace, the item, the budget and the types the
// key may see, and returns the capsule as it comes.

import { describe, expect, it, rs } from "@rstest/core";

// tasks.ts pulls rrule from esm.sh, which only Deno can load; nothing here uses it.
rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

import { anwConnectorModule } from "./modules/anw.ts";
import { registryTypesForKey } from "./modules/links.ts";
import type { KeyContext, ToolContext } from "./registry.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const ITEM = "44444444-4444-4444-8444-444444444444";

const key = (scopes: Record<string, string>): KeyContext =>
  ({ id: "key-1", workspaceId: WS, name: "D.I.", createdBy: "u-1", scopes, features: ["anw"] }) as KeyContext;

function ctxWith(scopes: Record<string, string>, answer: { data: unknown; error: unknown }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return Promise.resolve(answer);
    },
  };
  return { ctx: { key: key(scopes), db } as unknown as ToolContext, calls };
}

const capsuleTool = () => {
  const tool = anwConnectorModule.tools.find((t) => t.name === "anw_capsule");
  if (!tool) throw new Error("anw_capsule is not registered");
  return tool;
};

describe("anw_capsule tool", () => {
  it("is an ANW read tool that takes an item and a budget", () => {
    const tool = capsuleTool();
    expect(tool.access).toBe("view");
    expect(tool.hints).toBe("read");
    const schema = tool.inputSchema as { properties: Record<string, unknown>; required: string[] };
    expect(Object.keys(schema.properties).sort()).toEqual(["budget_tokens", "entity_id", "entity_type"]);
    expect(schema.required.sort()).toEqual(["entity_id", "entity_type"]);
  });

  it("asks the server for the key's workspace, with the types the key may see", async () => {
    const scopes = { tasks: "view", notes: "none", links: "view", chat: "edit" };
    const capsule = { item: { type: "task", id: ITEM }, items: [], budget_tokens: 1200, used_tokens: 5, truncated: false };
    const { ctx, calls } = ctxWith(scopes, { data: capsule, error: null });
    const out = await capsuleTool().handler({ entity_type: "task", entity_id: ITEM, budget_tokens: 1200 }, ctx);
    expect(out).toEqual(capsule);
    expect(calls).toEqual([
      {
        fn: "anw_capsule",
        args: {
          p_workspace_id: WS,
          p_type: "task",
          p_id: ITEM,
          p_budget_tokens: 1200,
          p_types: registryTypesForKey(scopes),
        },
      },
    ]);
    // A key without Notes never gets note titles; chat never comes through the spine.
    expect(calls[0].args.p_types).not.toContain("note");
    expect(calls[0].args.p_types).not.toContain("chat_channel");
  });

  it("leaves the budget to the server's default when none is given, and rounds a fractional one", async () => {
    const { ctx, calls } = ctxWith({ tasks: "view" }, { data: {}, error: null });
    await capsuleTool().handler({ entity_type: "task", entity_id: ITEM }, ctx);
    expect(calls[0].args).not.toHaveProperty("p_budget_tokens");
    await capsuleTool().handler({ entity_type: "task", entity_id: ITEM, budget_tokens: 99.7 }, ctx);
    expect(calls[1].args.p_budget_tokens).toBe(99);
  });

  it("refuses a missing or malformed item before calling the server", async () => {
    const { ctx, calls } = ctxWith({ tasks: "view" }, { data: {}, error: null });
    await expect(capsuleTool().handler({ entity_type: "task" }, ctx)).rejects.toThrow(/entity_id/);
    await expect(capsuleTool().handler({ entity_type: "task", entity_id: "not-a-uuid" }, ctx)).rejects.toThrow(
      /entity_id/,
    );
    await expect(capsuleTool().handler({ entity_id: ITEM }, ctx)).rejects.toThrow(/entity_type/);
    expect(calls).toEqual([]);
  });

  it("passes the server's refusal on in its words", async () => {
    const { ctx } = ctxWith({ tasks: "view" }, { data: null, error: { code: "P0002", message: "Not found." } });
    await expect(capsuleTool().handler({ entity_type: "task", entity_id: ITEM }, ctx)).rejects.toThrow("Not found.");
  });
});

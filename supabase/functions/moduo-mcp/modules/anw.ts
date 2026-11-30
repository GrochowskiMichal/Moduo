/**
 * ANW for agents (specs/anw-v1.md decision 4). Not a module with a key scope of
 * its own: its tools are listed and served only to a key whose workspace has
 * ANW switched on (KeyContext.features, loaded in liveKey). ANW-7 adds
 * anw_threads, ANW-13 anw_capsule; later blocks add the rest.
 */

import { keyCanSeeEntityType } from "../../_shared/contracts/mcp-key-scopes.ts";
import type { ConnectorModule, ToolContext } from "../registry.ts";
import { readable } from "./chat.ts";
import { registryTypesForKey } from "./links.ts";

type Row = Record<string, any>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function required(args: Record<string, unknown>, name: string): string {
  const v = args?.[name];
  if (typeof v === "string" && v.trim() !== "") return v.trim();
  throw new Error(`Missing required argument: ${name}`);
}

export const anwConnectorModule: ConnectorModule = {
  module: "anw",
  keyAccess: {
    allows: (key) => key.features?.includes("anw") ?? false,
    needs: "ANW switched on for this workspace",
    // AC1: the same words as every ANW server function, not the API-keys advice.
    refusal: "Not available in this workspace.",
  },
  tools: [
    // ANW-7 (AC11): the D.I. threads that concern the key's person.
    {
      name: "anw_threads",
      description:
        "The open D.I. threads (not wrapped up) in the D.I. channel about items the key's person is connected to (assigned, a member of its project, mentioned in the thread, or linked one hop away) and can see, most recent first. Each has its type, the item it's about, the first message, who started it and whether it's addressed to the person's D.I. Read a thread with chat_read (chain_id); answer with chat_reply.",
      access: "view",
      hints: "read",
      // Chat text and item titles: the key needs Chat: View, not only the switch.
      keyNeeds: [{ module: "chat", access: "view" }],
      inputSchema: { type: "object", properties: {} },
      handler: async (_args, ctx) => {
        const { data, error } = await ctx.db.rpc("anw_threads_for_me", { p_workspace_id: ctx.key.workspaceId });
        if (error) throw new Error(error.message);
        const rows = (Array.isArray(data) ? data : []) as Row[];
        return {
          threads: rows.map((t) => ({
            chain_id: t.root_id,
            type: t.di_act ?? null,
            // The item only when the key holds View on its type's module (the
            // server nulls it too); otherwise the thread is about nothing it can name.
            about: t.topic_type && t.topic_id && keyCanSeeEntityType(ctx.key.scopes, String(t.topic_type))
              ? { type: t.topic_type, id: t.topic_id, title: t.topic_label ?? null }
              : null,
            text: readable(t.body),
            from: t.author_label ?? null,
            addressed_to_me: t.addressed_to_me === true,
            replies: t.reply_count ?? 0,
            last_reply_at: t.last_reply_at ?? null,
            created_at: t.created_at,
          })),
        };
      },
    },
    {
      // ANW-13 (decision 16, AC19): ranking, access and budget are the server's
      // (anw_capsule); the tool adds the types this key may see.
      name: "anw_capsule",
      description:
        "Context around an item you can see, in one call: the item, then its linked items ranked by link kind, recency and how many people worked on them (one hop, then two), each with its title and text (mail: title only), trimmed to a token budget (≈ characters ÷ 4, default 4000). `truncated` says when something was left out.",
      access: "view",
      hints: "read",
      inputSchema: {
        type: "object",
        properties: {
          entity_type: { type: "string", description: "The item's type (task|note|event|contact|company|email_thread|…)." },
          entity_id: { type: "string", description: "The item's uuid." },
          budget_tokens: { type: "number", description: "Token budget for the whole capsule (default 4000)." },
        },
        required: ["entity_type", "entity_id"],
      },
      handler: async (args, ctx: ToolContext) => {
        const type = required(args, "entity_type");
        const id = required(args, "entity_id");
        if (!UUID.test(id)) throw new Error("entity_id must be the item's uuid.");
        const budget = Number(args?.budget_tokens);
        const { data, error } = await ctx.db.rpc("anw_capsule", {
          p_workspace_id: ctx.key.workspaceId,
          p_type: type,
          p_id: id,
          ...(args?.budget_tokens != null && Number.isFinite(budget) ? { p_budget_tokens: Math.min(Math.max(Math.floor(budget), 1), 1_000_000) } : {}),
          p_types: registryTypesForKey(ctx.key.scopes),
        });
        if (error) throw new Error(error.message);
        return data;
      },
    },
  ],
};

/**
 * ANW for agents (specs/anw-v1.md decision 4). Not a module with a key scope of
 * its own: its tools are listed and served only to a key whose workspace has
 * ANW switched on (KeyContext.features, loaded in liveKey). Later blocks add
 * the tools.
 */

import type { ConnectorModule } from "../registry.ts";
import { readable } from "./chat.ts";

type Row = Record<string, any>;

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
      inputSchema: { type: "object", properties: {} },
      handler: async (_args, ctx) => {
        const { data, error } = await ctx.db.rpc("anw_threads_for_me", { p_workspace_id: ctx.key.workspaceId });
        if (error) throw new Error(error.message);
        const rows = (Array.isArray(data) ? data : []) as Row[];
        return {
          threads: rows.map((t) => ({
            chain_id: t.root_id,
            type: t.di_act ?? null,
            about: { type: t.topic_type, id: t.topic_id, title: t.topic_label ?? null },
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
  ],
};

/**
 * ANW for agents (specs/anw-v1.md decision 4). Not a module with a key scope of
 * its own: its tools are listed and served only to a key whose workspace has
 * ANW switched on (KeyContext.features, loaded in liveKey). ANW-7 adds
 * anw_threads, ANW-8 anw_propose and anw_proposal_status, ANW-13 anw_capsule;
 * later blocks add the rest.
 */

import { ANW_PROPOSABLE_OPS } from "../../_shared/contracts/vocabularies.ts";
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
    {
      // ANW-8 (decisions 10, 11; AC12): a proposal with its reason. A Pencil
      // D.I.'s task writes become proposals by themselves; this one says why.
      name: "anw_propose",
      description:
        "Propose a task change for a person to approve, with your reason. It posts a PROPOSE message in the D.I. channel that @mentions your person and shows the task, the reason and each field before → after; someone who can edit the task approves or rejects it by replying, and any other reply is feedback for you. `op` is the change; `args` are its arguments: tasks_op_create_with {p_task: {title, bucket_id, …}, p_with?}, tasks_op_update_with {p_task_id, p_patch, p_with?}, tasks_op_set_status {p_task_id, p_status}, tasks_op_reschedule {p_task_id, p_scheduled_at}, tasks_op_assign {p_task_id, p_assignee_id}. Read the outcome with anw_proposal_status.",
      access: "edit",
      hints: { destructive: false, idempotent: false },
      inputSchema: {
        type: "object",
        properties: {
          op: { type: "string", enum: [...ANW_PROPOSABLE_OPS], description: "The change to propose." },
          args: { type: "object", description: "The change's arguments (see the description)." },
          reason: { type: "string", description: "Why, in a sentence: shown to the person deciding." },
        },
        required: ["op", "args", "reason"],
      },
      handler: async (args, ctx: ToolContext) => {
        const op = required(args, "op");
        const reason = required(args, "reason");
        const opArgs = args?.args;
        if (!opArgs || typeof opArgs !== "object" || Array.isArray(opArgs)) throw new Error("args must be an object.");
        const { data, error } = await ctx.db.rpc("anw_op_propose", {
          p_workspace_id: ctx.key.workspaceId,
          p_op_name: op,
          p_args: opArgs,
          p_reason: reason,
        });
        if (error) throw new Error(error.message);
        return proposalOut(data as Row);
      },
    },
    {
      // ANW-8 (AC13): the D.I. reads the outcome of its proposal.
      name: "anw_proposal_status",
      description:
        "A proposal's state (pending, approved, rejected, stale, cancelled or failed), who decided and when, why it wasn't applied (error), what it made (result), and replies that were feedback for you (each with its message id: read them with chat_read).",
      access: "view",
      hints: "read",
      inputSchema: {
        type: "object",
        properties: { proposal_id: { type: "string", description: "The proposal's id (from anw_propose or a task write)." } },
        required: ["proposal_id"],
      },
      handler: async (args, ctx: ToolContext) => {
        const id = required(args, "proposal_id");
        if (!UUID.test(id)) throw new Error("proposal_id must be the proposal's uuid.");
        const { data, error } = await ctx.db.rpc("anw_proposal", { p_workspace_id: ctx.key.workspaceId, p_id: id });
        if (error) throw new Error(error.message);
        return proposalOut(data as Row);
      },
    },
  ],
};

/** A proposal as an agent reads it. */
function proposalOut(p: Row | null): Row {
  if (!p) throw new Error("That proposal isn't there.");
  return {
    proposal_id: p.id,
    op: p.op_name,
    about: p.entity_id ? { type: p.entity_type, id: p.entity_id } : { type: "bucket", id: p.bucket_id },
    reason: p.reason ?? null,
    before: p.before ?? {},
    args: p.args ?? {},
    state: p.state,
    decided_by: p.decided_by ?? null,
    decided_at: p.decided_at ?? null,
    error: p.error ?? null,
    result: p.result ?? null,
    message_id: p.message_id ?? null,
    feedback: Array.isArray(p.feedback) ? p.feedback : [],
    created_at: p.created_at ?? null,
  };
}

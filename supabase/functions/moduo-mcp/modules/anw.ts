/**
 * ANW for agents (specs/anw-v1.md decision 4). Not a module with a key scope of
 * its own: its tools are listed and served only to a key whose workspace has
 * ANW switched on (KeyContext.features, loaded in liveKey). ANW-7 adds
 * anw_threads, ANW-13 anw_capsule; later blocks add the rest.
 */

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
      // ANW-11 (decisions 12–14, AC16): the server posts the question in the
      // D.I. channel, authored by the D.I., @mentioning whom it asks.
      name: "anw_ask",
      description:
        "Ask your person, or any member, a question in the D.I. channel. It @mentions them; they answer only by replying in its thread, and their first reply is the answer (a number or an option's label picks that option, anything else is free text). Optionally about one item (task, event, note or project), with 2–4 options, a default option (its number) and a due time: past it, the question takes its default or expires. Read the answer with anw_question.",
      access: "edit",
      hints: { destructive: false, idempotent: false },
      inputSchema: {
        type: "object",
        properties: {
          question: { type: "string", description: "The question, up to 2000 characters." },
          addressed_to: {
            type: "string",
            description: "The member's user id to ask. Leave out to ask your own person.",
          },
          options: {
            type: "array",
            items: { type: "string" },
            minItems: 2,
            maxItems: 4,
            description: "2–4 short options, numbered 1–4 in the message.",
          },
          default_option: { type: "number", description: "The number (1–4) of the option taken when it's due." },
          due_at: { type: "string", description: "ISO 8601 time; unanswered by then, it takes its default or expires." },
          entity_type: { type: "string", description: "The item it's about: task, event, note or bucket (project)." },
          entity_id: { type: "string", description: "The item's uuid." },
        },
        required: ["question"],
      },
      handler: async (args, ctx: ToolContext) => {
        const { data, error } = await ctx.db.rpc("anw_op_ask", {
          p_workspace_id: ctx.key.workspaceId,
          ...askArgs(args),
        });
        if (error) throw new Error(error.message);
        return { question: questionOut(data as Row) };
      },
    },
    {
      // ANW-11 (AC16, AC17): the answer, or which way a due question went.
      name: "anw_question",
      description:
        "Read a question your D.I. asked (or one your person asked or was asked): its state (open, answered, defaulted when due with a default, expired when due without one, cancelled), the answer, the picked option's number and who answered.",
      access: "view",
      hints: "read",
      inputSchema: {
        type: "object",
        properties: { question_id: { type: "string", description: "The question's id (from anw_ask)." } },
        required: ["question_id"],
      },
      handler: async (args, ctx: ToolContext) => {
        const id = required(args, "question_id");
        if (!UUID.test(id)) throw new Error("question_id must be the question's uuid.");
        const { data, error } = await ctx.db.rpc("anw_question", { p_workspace_id: ctx.key.workspaceId, p_id: id });
        if (error) throw new Error(error.message);
        return { question: questionOut(data as Row) };
      },
    },
  ],
};

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function askItem(args: Record<string, unknown>): Record<string, string> {
  const type = text(args?.entity_type);
  const id = text(args?.entity_id);
  if (Boolean(type) !== Boolean(id)) throw new Error("Give both entity_type and entity_id, or neither.");
  if (id && !UUID.test(id)) throw new Error("entity_id must be the item's uuid.");
  return id ? { p_entity_type: type, p_entity_id: id } : {};
}

function askChoices(args: Record<string, unknown>): Record<string, unknown> {
  const options = args?.options;
  if (options != null && (!Array.isArray(options) || options.some((o) => typeof o !== "string"))) {
    throw new Error("options must be a list of 2–4 texts.");
  }
  const def = args?.default_option;
  if (def != null && !(typeof def === "number" && Number.isInteger(def))) {
    throw new Error("default_option must be an option's number.");
  }
  return { ...(Array.isArray(options) ? { p_options: options } : {}), ...(def != null ? { p_default_option: def } : {}) };
}

/** anw_ask's arguments, checked, as anw_op_ask takes them (only what was given). */
function askArgs(args: Record<string, unknown>): Record<string, unknown> {
  const question = required(args, "question");
  const to = text(args?.addressed_to);
  if (to && !UUID.test(to)) throw new Error("addressed_to must be the member's user id.");
  const due = text(args?.due_at);
  if (due && Number.isNaN(Date.parse(due))) throw new Error("due_at must be an ISO 8601 time.");
  return {
    p_question: question,
    ...(to ? { p_addressed_to: to } : {}),
    ...askChoices(args),
    ...(due ? { p_due_at: due } : {}),
    ...askItem(args),
  };
}

/** A question as the D.I. reads it. */
function questionOut(q: Row) {
  return {
    id: q.id,
    question: q.question,
    addressed_to: q.addressed_to,
    about: q.entity_id ? { type: q.entity_type, id: q.entity_id } : null,
    options: Array.isArray(q.options) ? q.options : null,
    default_option: q.default_option ?? null,
    due_at: q.due_at ?? null,
    state: q.state,
    answer: q.answer ?? null,
    answer_option: q.answer_option ?? null,
    answered_by: q.answered_by ?? null,
    answered_at: q.answered_at ?? null,
    message_id: q.message_id ?? null,
    created_at: q.created_at,
  };
}

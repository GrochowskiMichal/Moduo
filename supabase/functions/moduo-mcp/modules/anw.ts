/**
 * ANW for agents (specs/anw-v1.md decision 4). Not a module with a key scope of
 * its own: its tools are listed and served only to a key whose workspace has
 * ANW switched on (KeyContext.features, loaded in liveKey). ANW-7 adds
 * anw_threads, ANW-8 anw_propose and anw_proposal_status, ANW-11 anw_ask and
 * anw_question, ANW-13 anw_capsule, ANW-15 anw_wakes_pending;
 * later blocks add the rest.
 *
 * Leases (ANW-5, decision 9): a D.I.'s write to a task or event takes that
 * item's lease in the database; these tools list, renew and release them. The
 * server refuses a key that isn't bound to a D.I. ("Only a D.I. holds leases.")
 * and a lease another D.I. holds ("Held by <agent> until HH:MM UTC.").
 */

import { keyCanSeeEntityType } from "../../_shared/contracts/mcp-key-scopes.ts";
import {
  ANW_LEASE_ENTITY_TYPES,
  ANW_PROPOSABLE_OPS,
  isAnwLeaseEntityType,
} from "../../_shared/contracts/vocabularies.ts";
import type { ConnectorModule, KeyContext, ToolContext } from "../registry.ts";
import { resolveTaskRef } from "../task-ref.ts";
import { readable } from "./chat.ts";
import { registryTypesForKey } from "./links.ts";

type Row = Record<string, any>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A lease as agents read it. */
export function shapeLease(l: Row): Row {
  return {
    item: { type: l.entity_type, id: l.entity_id },
    expires_at: l.expires_at,
    taken_at: l.taken_at,
    renewed_at: l.renewed_at,
  };
}

/** The item a lease tool names: its type and id (a task may be named by handle). */
async function leaseItem(args: Row, ctx: ToolContext): Promise<{ type: string; id: string }> {
  const type = args?.item_type;
  if (!isAnwLeaseEntityType(type)) {
    throw new Error(`item_type must be one of: ${ANW_LEASE_ENTITY_TYPES.join(", ")}.`);
  }
  const raw = typeof args?.item_id === "string" ? args.item_id.trim() : "";
  if (!raw) throw new Error("Missing required argument: item_id");
  if (type === "event" && !UUID.test(raw)) throw new Error("item_id must be the event's uuid.");
  return { type, id: type === "task" ? await resolveTaskRef(ctx, raw) : raw };
}

async function rpc(ctx: ToolContext, fn: string, args: Row): Promise<unknown> {
  const { data, error } = await ctx.db.rpc(fn, { p_workspace_id: ctx.key.workspaceId, ...args });
  if (error) throw new Error(error.message);
  return data;
}

const itemSchema = {
  item_type: { type: "string", enum: [...ANW_LEASE_ENTITY_TYPES], description: "task or event." },
  item_id: { type: "string", minLength: 1, description: "The task's handle (MOD-142) or uuid, or the event's uuid." },
};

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
    {
      name: "anw_leases",
      description:
        "The leases your D.I. holds now: each task or event it wrote in the last lease length (15 minutes unless the workspace set another), with when it expires. Writing an item takes or renews its lease; while you hold it, another D.I.'s write to it is refused. People are never held back.",
      access: "view",
      hints: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      handler: async (_args, ctx) => {
        const data = await rpc(ctx, "anw_my_leases", {});
        return { leases: ((data ?? []) as Row[]).map(shapeLease) };
      },
    },
    {
      name: "anw_lease_heartbeat",
      description:
        "Renew your D.I.'s lease on a task or event for another full lease length, while you keep working on it without writing. Refused when another D.I. holds it, or when you hold none (writing to the item takes it).",
      access: "edit",
      hints: { destructive: false, idempotent: true },
      inputSchema: {
        type: "object",
        properties: itemSchema,
        required: ["item_type", "item_id"],
        additionalProperties: false,
      },
      handler: async (args, ctx) => {
        const item = await leaseItem(args, ctx);
        const data = await rpc(ctx, "anw_op_lease_heartbeat", { p_entity_type: item.type, p_entity_id: item.id });
        const row = (Array.isArray(data) ? data[0] : data) as Row | null;
        return row ? shapeLease(row) : null;
      },
    },
    {
      name: "anw_lease_release",
      description:
        "Let go of your D.I.'s lease on a task or event when you're done with it, so another D.I. can write to it at once. released: false when you held none. The item itself doesn't change.",
      access: "edit",
      hints: { destructive: false, idempotent: true },
      inputSchema: {
        type: "object",
        properties: itemSchema,
        required: ["item_type", "item_id"],
        additionalProperties: false,
      },
      handler: async (args, ctx) => {
        const item = await leaseItem(args, ctx);
        const released = await rpc(ctx, "anw_op_lease_release", { p_entity_type: item.type, p_entity_id: item.id });
        return { item, released: released === true };
      },
    },
    // ANW-7 (AC11): the D.I. threads that concern the key's person.
    {
      name: "anw_threads",
      description:
        "The open agent threads (not wrapped up) in the Crew channel about items the key's person is connected to (assigned, a member of its project, mentioned in the thread, or linked one hop away) and can see, most recent first. Each has its type, the item it's about, the first message, who started it and whether it's addressed to you (to this key's agent; for a key without one, to any of the person's agents; addressed_di says which). Read a thread with chat_read (chain_id); answer with chat_reply.",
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
    {
      // ANW-8 (decisions 10, 11; AC12): a proposal with its reason. A Pencil
      // D.I.'s task writes become proposals by themselves; this one says why.
      name: "anw_propose",
      description:
        "Propose a task or calendar change for a person to approve, with your reason. It posts a PROPOSE message in the Crew channel that @mentions your person and shows the item, the reason and each field before → after (an item not everyone there can see is named only to those who can); someone who can edit the task (for an event: your person, whose calendar it is) approves or rejects it by replying, and any other reply is feedback for you. `op` is the change; `args` are its arguments: tasks_op_create_with {p_task: {title, bucket_id, …}, p_with?}, tasks_op_update_with {p_task_id, p_patch, p_with?}, tasks_op_set_status {p_task_id, p_status}, tasks_op_reschedule {p_task_id, p_scheduled_at}, tasks_op_assign {p_task_id, p_assignee_id}, calendar_op_event_create {p_title, p_starts_at, p_ends_at, p_all_day?, p_rrule?, p_description?, p_location?, p_attendees?, p_conference_url?, p_is_private?, p_calendar_id?}, calendar_op_event_update {p_event_id, p_patch: {title?, startsAt?, endsAt?, allDay?, rrule?, description?, location?, attendees?, conferenceUrl?, isPrivate?, calendarId?}}, calendar_op_event_delete {p_event_id}, calendar_op_event_occurrence_update {p_series_id, p_original_start, p_patch} and calendar_op_event_occurrence_delete {p_series_id, p_original_start} for one occurrence of a repeat. Proposed new and moved events show on your person's calendar as dashed blocks until decided. Read the outcome with anw_proposal_status.",
      access: "edit",
      hints: { destructive: false, idempotent: false },
      // anw_op_propose refuses a key without Edit for the change's module
      // (Tasks or Calendar; its own scope, before the mandate caps it): a person
      // applies the change, the key must be able to; a Pencil mandate there
      // lists it (registry DI_PROPOSE_TOOLS). It posts in the D.I. channel as
      // the key: Chat: Edit, which the Chat mandate doesn't cap there
      // (registry DI_ROOM_TOOLS).
      keyNeeds: [{ module: "chat", access: "edit" }],
      keyNeedsAny: [
        { module: "tasks", access: "edit" },
        { module: "calendar", access: "edit" },
      ],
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
      // anw_proposal answers only when the key's Tasks (a task's) or Calendar
      // (an event's) permission isn't none.
      keyNeedsAny: [
        { module: "tasks", access: "view" },
        { module: "calendar", access: "view" },
      ],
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
    {
      // ANW-11 (decisions 12–14, AC16): the server posts the question in the
      // D.I. channel, authored by the D.I., @mentioning whom it asks.
      name: "anw_ask",
      description:
        "Ask your person, or any member, a question in the Crew channel. It @mentions them; they answer only by replying in its thread, and their first reply is the answer (a number or an option's label picks that option, anything else is free text). Optionally about one item (task, event, note or project), with 2–4 options, a default option (its number) and a due time: past it, the question takes its default or expires. Read the answer with anw_question.",
      access: "edit",
      hints: { destructive: false, idempotent: false },
      // anw_op_ask posts as the key (chat__key_actor('edit')): Chat: Edit, which
      // the Chat mandate doesn't cap in the D.I. channel (registry DI_ROOM_TOOLS).
      keyNeeds: [{ module: "chat", access: "edit" }],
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
      // The question and its answer are chat text: the key needs Chat: View too
      // (anw_question refuses it in the same words).
      keyNeeds: [{ module: "chat", access: "view" }],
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
        return { question: questionOut(data as Row, ctx.key.scopes) };
      },
    },
    {
      // ANW-15 (decision 21, AC21): what woke the D.I. The server checks only
      // the switch and that the key is a D.I.'s, so no module scope.
      name: "anw_wakes_pending",
      description:
        "What is waiting for your D.I., oldest first: one wake per thread, each with why (mention, request, feedback, answer, or your own hands-off schedule and daily summary), the thread's chain_id (thread_root_id, read it with chat_read), the newest message and every message that joined it, who asked each and under which rule (instruction: your person; answer, propose or act: someone else's request under your Requests from others), and not_before when the hourly limit holds it back. Only a D.I.'s key reads its wakes. A run working on one wake sends its id as the x-moduo-wake-id header on every request to Moduo (a runner's claimed wakes count when it names none). While that wake holds someone else's request, your reads show only items they can see too and no mail; below May act you change nothing but chat (reply, ask, propose); under May act your changes are recorded as asked by them.",
      access: "view",
      hints: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      handler: async (_args, ctx: ToolContext) => {
        // The server's words, without a round trip for a key that can't have wakes.
        if (!ctx.key.di) throw new Error("Only a D.I.'s key reads its wakes.");
        const data = await rpc(ctx, "anw_wakes_pending", {});
        return { wakes: Array.isArray(data) ? data : [] };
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
function questionOut(q: Row, scopes?: KeyContext["scopes"]) {
  // Read back (anw_question): the item only when the key holds View on its
  // type's module, as the server does; anw_ask's caller named the item itself.
  const about = !q.entity_id
    ? null
    : !scopes
      ? { type: q.entity_type, id: q.entity_id }
      : keyCanSeeEntityType(scopes, String(q.entity_type))
        ? { type: q.entity_type, id: q.entity_id, title: q.entity_title ?? null }
        : null;
  return {
    id: q.id,
    question: q.question,
    addressed_to: q.addressed_to,
    about,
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

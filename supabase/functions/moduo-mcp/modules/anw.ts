/**
 * ANW for agents (specs/anw-v1.md decision 4). Not a module with a key scope of
 * its own: its tools are listed and served only to a key whose workspace has
 * ANW switched on (KeyContext.features, loaded in liveKey).
 *
 * Leases (ANW-5, decision 9): a D.I.'s write to a task or event takes that
 * item's lease in the database; these tools list, renew and release them. The
 * server refuses a key that isn't bound to a D.I. ("Only a D.I. holds leases.")
 * and a lease another D.I. holds ("Held by D.I. <Person> until HH:MM UTC.").
 */

import { ANW_LEASE_ENTITY_TYPES, isAnwLeaseEntityType } from "../../_shared/contracts/vocabularies.ts";
import type { ConnectorModule, ToolContext } from "../registry.ts";
import { resolveTaskRef } from "../task-ref.ts";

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
  ],
};

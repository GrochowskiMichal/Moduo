/**
 * ANW for web and desktop (specs/anw-v1.md decision 3): the workspace switch,
 * read through anw_workspace_enabled, the D.I. record (ANW-2) and an item's
 * live lease (ANW-6). Supabase-direct on both surfaces.
 */

import {
  normalizeAnwProposalState,
  normalizeAnwQuestionState,
  normalizeAnwTopicType,
} from "@contracts/vocabularies";

import { runQuery, runRpc, untypedDb } from "./runtime.db";
import type {
  AnwProposal,
  AnwQuestion,
  AnwRuntime,
  DelegatedIdentity,
  DiMandate,
  ItemLease,
  ItemProposal,
} from "./runtime.types.anw";
import { supabaseClient } from "./runtime.web.client";

type DiRow = {
  id: string;
  workspace_id: string;
  principal_id: string;
  name: string;
  mandate: DiMandate;
  state: DelegatedIdentity["state"];
  requests_from_others: DelegatedIdentity["requestsFromOthers"];
  hands_off: boolean;
  created_at: string;
  updated_at: string;
  revoked_at: string | null;
};

/** One D.I. from the server's JSON. */
export function diFromRow(row: DiRow): DelegatedIdentity {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    principalId: row.principal_id,
    name: row.name,
    mandate: row.mandate,
    state: row.state,
    requestsFromOthers: row.requests_from_others,
    handsOff: row.hands_off,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revokedAt: row.revoked_at,
  };
}

type ItemProposalRow = {
  id: string;
  di_id: string;
  di_name: string;
  message_id: string;
  channel_id: string;
  created_at: string;
};

/** The item's pending proposals from the server's JSON. */
export function itemProposalsFromRows(rows: unknown): ItemProposal[] {
  if (!Array.isArray(rows)) return [];
  return (rows as ItemProposalRow[])
    .filter((r) => r && typeof r.message_id === "string" && typeof r.channel_id === "string")
    .map((r) => ({
      id: r.id,
      diId: r.di_id,
      diName: r.di_name,
      messageId: r.message_id,
      channelId: r.channel_id,
      createdAt: r.created_at,
    }));
}

const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);
const numOrNull = (v: unknown): number | null => (typeof v === "number" ? v : null);

type JsonObject = Record<string, unknown>;

const objectOr = (v: unknown): JsonObject =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObject) : {};

/** Each op's proposed values by field, as anw_op_propose reads its arguments. */
function proposedValues(opName: string, args: JsonObject): JsonObject {
  switch (opName) {
    case "tasks_op_update_with":
      return objectOr(args.p_patch);
    case "tasks_op_create_with":
      return objectOr(args.p_task);
    case "tasks_op_set_status":
      return { status: args.p_status ?? null };
    case "tasks_op_reschedule":
      return { scheduled_at: args.p_scheduled_at ?? null };
    case "tasks_op_assign":
      return { assignee_id: args.p_assignee_id ?? null };
    default:
      return {};
  }
}

/** One proposal from anw_proposal's JSON: before → after per field, in field order. */
export function proposalFromJson(json: unknown): AnwProposal {
  const p = objectOr(json);
  const opName = typeof p.op_name === "string" ? p.op_name : "";
  const after = proposedValues(opName, objectOr(p.args));
  const before = objectOr(p.before);
  return {
    id: String(p.id),
    opName,
    entityType: typeof p.entity_type === "string" ? p.entity_type : "task",
    entityId: strOrNull(p.entity_id),
    state: normalizeAnwProposalState(p.state),
    error: strOrNull(p.error),
    changes: Object.keys(after)
      .sort()
      .map((field) => ({
        field,
        before: before[field] ?? null,
        after: after[field] ?? null,
      })),
  };
}

type QuestionRow = Record<string, unknown>;

/** One question from its anw_questions row (lax: unknown fields read as empty). */
export function questionFromRow(row: QuestionRow): AnwQuestion {
  const type = normalizeAnwTopicType(row.entity_type);
  const entityId = strOrNull(row.entity_id);
  const options = Array.isArray(row.options)
    ? row.options.filter((o): o is string => typeof o === "string")
    : null;
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    diId: String(row.di_id),
    askedBy: String(row.asked_by),
    addressedTo: String(row.addressed_to),
    about: type && entityId ? { type, id: entityId } : null,
    question: typeof row.question === "string" ? row.question : "",
    options: options && options.length > 0 ? options : null,
    defaultOption: numOrNull(row.default_option),
    dueAt: strOrNull(row.due_at),
    state: normalizeAnwQuestionState(row.state),
    answer: strOrNull(row.answer),
    answerOption: numOrNull(row.answer_option),
    answeredBy: strOrNull(row.answered_by),
    answeredAt: strOrNull(row.answered_at),
    messageId: strOrNull(row.message_id),
  };
}

// Not in the generated prod types until the migrations ship. Each call names
// its RPC literally: min-build.test.ts reads the names from the source.
const db = () => untypedDb(supabaseClient);

type LeaseRow = {
  entity_type: ItemLease["entityType"];
  entity_id: string;
  di_id: string;
  expires_at: string;
};

/** One feed per open item; the sequence keeps two views of one item on their own topics. */
let leaseFeedSeq = 0;

async function one(call: ReturnType<ReturnType<typeof db>["rpc"]>): Promise<DelegatedIdentity> {
  return diFromRow((await runRpc(call)) as DiRow);
}

export const webAnw: AnwRuntime = {
  async isEnabled(workspaceId) {
    const data = await runRpc(db().rpc("anw_workspace_enabled", { p_workspace_id: workspaceId }));
    return data === true;
  },
  async listDis(workspaceId) {
    const data = (await runRpc(db().rpc("anw_dis", { p_workspace_id: workspaceId }))) as
      DiRow[] | null;
    return (data ?? []).map(diFromRow);
  },
  createDi(workspaceId, mandate) {
    // The mandate is sent only when given: the server's defaults fill the rest.
    return one(
      db().rpc("anw_op_di_create", {
        p_workspace_id: workspaceId,
        ...(mandate ? { p_mandate: mandate } : {}),
      }),
    );
  },
  setDiMandate(diId, mandate) {
    return one(db().rpc("anw_op_di_set_mandate", { p_di_id: diId, p_mandate: mandate }));
  },
  pauseDi(diId) {
    return one(db().rpc("anw_op_di_pause", { p_di_id: diId }));
  },
  resumeDi(diId) {
    return one(db().rpc("anw_op_di_resume", { p_di_id: diId }));
  },
  revokeDi(diId) {
    return one(db().rpc("anw_op_di_revoke", { p_di_id: diId }));
  },
  setDiRequests(diId, requests) {
    return one(
      db().rpc("anw_op_di_set_requests", {
        p_di_id: diId,
        p_requests: requests,
      }),
    );
  },
  async itemProposals(workspaceId, entityType, entityId) {
    const data = await runRpc(
      db().rpc("anw_item_proposals", {
        p_workspace_id: workspaceId,
        p_entity_type: entityType,
        p_entity_id: entityId,
      }),
    );
    return itemProposalsFromRows(data);
  },
  async getProposal(workspaceId, proposalId) {
    const data = await runRpc(
      db().rpc("anw_proposal", {
        p_workspace_id: workspaceId,
        p_id: proposalId,
      }),
    );
    return proposalFromJson(data);
  },
  async itemLease(workspaceId, entityType, entityId) {
    const row = (await runQuery(
      db()
        .from("anw_leases")
        .select("entity_type, entity_id, di_id, expires_at")
        .eq("workspace_id", workspaceId)
        .eq("entity_type", entityType)
        .eq("entity_id", entityId)
        .is("released_at", null)
        .maybeSingle(),
    )) as LeaseRow | null;
    if (!row) return null;
    // The name is derived on the server ("D.I. <first name>"), so it comes
    // from anw_dis; a failed name read still shows the lease, unnamed.
    const holder = (await webAnw.listDis(workspaceId).catch(() => [])).find(
      (d) => d.id === row.di_id,
    );
    return {
      entityType: row.entity_type,
      entityId: row.entity_id,
      diId: row.di_id,
      holderName: holder?.name ?? null,
      expiresAt: row.expires_at,
    };
  },
  watchLease(workspaceId, entityType, entityId, onChange) {
    // Realtime reads through the subscriber's RLS (anw_leases_select); a
    // release is an UPDATE, so every take, renewal and release arrives here.
    // Every (re)join re-reads too: a change while the feed was down is missed.
    leaseFeedSeq += 1;
    const channel = supabaseClient
      .channel(`anw-lease:${workspaceId}:${entityType}:${entityId}:${leaseFeedSeq}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "anw_leases",
          filter: `entity_id=eq.${entityId}`,
        },
        (payload) => {
          const row = (payload.new ?? payload.old) as Partial<LeaseRow> | null;
          if (!row?.entity_type || row.entity_type === entityType) onChange();
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") onChange();
      });
    return () => {
      void supabaseClient.removeChannel(channel);
    };
  },
  async getQuestion(questionId) {
    const { data, error } = await db()
      .from("anw_questions")
      .select("*")
      .eq("id", questionId)
      .maybeSingle();
    if (error) throw error;
    return data ? questionFromRow(data as QuestionRow) : null;
  },
  cloud: {
    async status(diId) {
      const row = (await runRpc(db().rpc("anw_cloud_trigger_status", { p_di_id: diId }))) as {
        saved?: boolean;
        host?: string | null;
        daily_budget?: number;
        used_today?: number;
        last_called_at?: string | null;
        runner_seen_at?: string | null;
      } | null;
      return {
        saved: row?.saved === true,
        host: row?.host ?? null,
        dailyBudget: row?.daily_budget ?? 10,
        usedToday: row?.used_today ?? 0,
        lastCalledAt: row?.last_called_at ?? null,
        runnerSeenAt: row?.runner_seen_at ?? null,
      };
    },
    async save(diId, url, token) {
      await invokeWake({ di_id: diId, url, token });
    },
    async remove(diId) {
      await invokeWake({ di_id: diId, remove: true });
    },
  },
};

const WAKE_ERRORS: Record<string, string> = {
  bad_url: "Paste the routine's trigger URL (https://api.anthropic.com/…).",
  bad_token: "Paste the routine's token.",
  forbidden: "Only you can set up your D.I.'s cloud fallback.",
};

/** The anw-wake function's save path (ANW-18): the token goes in, never out. */
async function invokeWake(body: Record<string, unknown>): Promise<void> {
  const { data, error } = await supabaseClient.functions.invoke("anw-wake", {
    body,
  });
  if (!error) return;
  let code: string | undefined = (data as { error?: string } | null)?.error;
  const context = (error as { context?: Response }).context;
  if (!code && context && typeof context.json === "function") {
    code = ((await context.json().catch(() => null)) as { error?: string } | null)?.error;
  }
  throw new Error((code && WAKE_ERRORS[code]) || "Couldn't save the cloud fallback.");
}

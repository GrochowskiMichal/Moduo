/**
 * ANW for web and desktop (specs/anw-v1.md decision 3): the workspace switch,
 * read through anw_workspace_enabled, the D.I. record (ANW-2) and an item's
 * live lease (ANW-6). Supabase-direct on both surfaces.
 */

import {
  type AnwLeaseEntityType,
  isAnwWakeReason,
  isDiColor,
  isDiEffort,
  isDiFace,
  isDiModel,
  normalizeAnwProposalState,
  normalizeAnwQuestionState,
  normalizeAnwTopicType,
} from "@contracts/vocabularies";

import { runQuery, runRpc, untypedDb } from "./runtime.db";
import type {
  AnwBoard,
  AnwProposal,
  AnwQuestion,
  AnwRuntime,
  AnwWorkspaceState,
  CalendarProposal,
  DelegatedIdentity,
  DiHandsOff,
  DiLimits,
  DiMandate,
  ItemLease,
  ItemProposal,
  WakeClaim,
} from "./runtime.types.anw";
import { supabaseClient } from "./runtime.web.client";

type DiRow = {
  id: string;
  workspace_id: string;
  principal_id: string;
  name: string;
  color?: string | null;
  face?: string;
  role?: string | null;
  model?: string;
  effort?: string;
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
    color: isDiColor(row.color) ? row.color : null,
    face: isDiFace(row.face) ? row.face : "f1",
    role: row.role ?? null,
    model: isDiModel(row.model) ? row.model : "auto",
    effort: isDiEffort(row.effort) ? row.effort : "auto",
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

type CalendarProposalRow = Record<string, unknown>;

/** The caller's pending calendar proposals from anw_calendar_proposals' JSON (lax). */
export function calendarProposalsFromRows(rows: unknown): CalendarProposal[] {
  if (!Array.isArray(rows)) return [];
  return (rows as CalendarProposalRow[]).flatMap((r): CalendarProposal[] => {
    if (!r || typeof r.message_id !== "string" || typeof r.channel_id !== "string") return [];
    const startMs = Date.parse(String(r.starts_at));
    const endMs = Date.parse(String(r.ends_at));
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
    return [
      {
        id: String(r.id),
        diName: typeof r.di_name === "string" ? r.di_name : "D.I.",
        kind: r.kind === "create" ? "create" : "move",
        eventId: typeof r.event_id === "string" ? r.event_id : null,
        title: typeof r.title === "string" ? r.title : "",
        startMs,
        endMs,
        allDay: r.all_day === true,
        messageId: r.message_id,
        channelId: r.channel_id,
        // Decision 14: the message names nothing, so the block carries the change.
        reason: typeof r.reason === "string" ? r.reason : null,
        changes: proposalFromJson(r).changes,
      },
    ];
  });
}

const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);

type JsonRow = Record<string, unknown>;
const rowsOf = (v: unknown): JsonRow[] =>
  Array.isArray(v) ? (v.filter((r) => r && typeof r === "object") as JsonRow[]) : [];
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The Board from `anw_board`'s JSON; rows without what opens them are dropped. */
export function boardFromJson(data: unknown): AnwBoard {
  const o = (data && typeof data === "object" ? data : {}) as JsonRow;
  return {
    channelId: strOrNull(o.channel_id),
    dis: rowsOf(o.dis)
      .filter((r) => typeof r.id === "string")
      .map((r) => ({
        id: str(r.id),
        principalId: str(r.principal_id),
        name: str(r.name),
        face: isDiFace(r.face) ? r.face : null,
        color: isDiColor(r.color) ? r.color : null,
        person: typeof r.person === "string" && r.person.trim() ? r.person : null,
        working: r.working === true,
        activity: typeof r.activity === "string" && r.activity.trim() ? r.activity.trim() : null,
        availableNow: r.available_now === true,
      })),
    leases: rowsOf(o.leases)
      .filter(
        (r) =>
          (r.entity_type === "task" || r.entity_type === "event") &&
          typeof r.entity_id === "string",
      )
      .map((r) => ({
        entityType: r.entity_type as AnwLeaseEntityType,
        entityId: str(r.entity_id),
        title: strOrNull(r.title),
        diId: str(r.di_id),
        diName: str(r.di_name),
        expiresAt: str(r.expires_at),
      })),
    approvals: rowsOf(o.approvals)
      .filter((r) => typeof r.message_id === "string" && typeof r.channel_id === "string")
      .map((r) => ({
        id: str(r.id),
        diId: str(r.di_id),
        diName: str(r.di_name),
        entityType: str(r.entity_type),
        entityId: strOrNull(r.entity_id),
        title: strOrNull(r.title),
        messageId: str(r.message_id),
        channelId: str(r.channel_id),
        createdAt: str(r.created_at),
      })),
    questions: rowsOf(o.questions)
      .filter((r) => typeof r.message_id === "string" && typeof r.channel_id === "string")
      .map((r) => ({
        id: str(r.id),
        diId: str(r.di_id),
        diName: str(r.di_name),
        question: str(r.question),
        entityType: strOrNull(r.entity_type),
        entityId: strOrNull(r.entity_id),
        messageId: str(r.message_id),
        channelId: str(r.channel_id),
        dueAt: strOrNull(r.due_at),
        createdAt: str(r.created_at),
      })),
  };
}
const numOrNull = (v: unknown): number | null => (typeof v === "number" ? v : null);

type JsonObject = Record<string, unknown>;

const objectOr = (v: unknown): JsonObject =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObject) : {};

/** calendar_op_event_create's arguments by the update patch's field names. */
const CREATE_FIELDS: Record<string, string> = {
  p_title: "title",
  p_starts_at: "startsAt",
  p_ends_at: "endsAt",
  p_all_day: "allDay",
  p_rrule: "rrule",
  p_description: "description",
  p_calendar_id: "calendarId",
  p_location: "location",
  p_attendees: "attendees",
  p_conference_url: "conferenceUrl",
  p_is_private: "isPrivate",
};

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
    // ANW-10: the calendar's, by the patch's names (as the server's message).
    case "calendar_op_event_update":
    case "calendar_op_event_occurrence_update":
      return objectOr(args.p_patch);
    case "calendar_op_event_create":
      return Object.fromEntries(
        Object.entries(args).flatMap(([k, v]) => {
          const field = CREATE_FIELDS[k];
          return field ? [[field, v]] : [];
        }),
      );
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
    reason: strOrNull(p.reason),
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
  async board(workspaceId) {
    return boardFromJson(await runRpc(db().rpc("anw_board", { p_workspace_id: workspaceId })));
  },
  async exportData(workspaceId) {
    return runRpc(db().rpc("anw_export", { p_workspace_id: workspaceId }));
  },
  async isEnabled(workspaceId) {
    const data = await runRpc(db().rpc("anw_workspace_enabled", { p_workspace_id: workspaceId }));
    return data === true;
  },
  async listDis(workspaceId) {
    const data = (await runRpc(db().rpc("anw_dis", { p_workspace_id: workspaceId }))) as
      DiRow[] | null;
    return (data ?? []).map(diFromRow);
  },
  createDi(workspaceId, mandate, identity) {
    // The mandate and identity are sent only when given: the server's defaults fill the rest.
    return one(
      db().rpc("anw_op_di_create", {
        p_workspace_id: workspaceId,
        ...(mandate ? { p_mandate: mandate } : {}),
        ...(identity ? { p_identity: identity } : {}),
      }),
    );
  },
  setDiIdentity(diId, identity) {
    return one(db().rpc("anw_op_di_set_identity", { p_di_id: diId, p_identity: identity }));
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
  async calendarProposals(workspaceId) {
    const data = await runRpc(db().rpc("anw_calendar_proposals", { p_workspace_id: workspaceId }));
    return calendarProposalsFromRows(data);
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
  runner: {
    async claim(diId, device) {
      const data = await runRpc(db().rpc("anw_op_wake_claim", { p_di_id: diId, p_device: device }));
      return wakeClaimFromJson(data);
    },
    async progress(runId, text) {
      const data = await runRpc(db().rpc("anw_op_run_progress", { p_run_id: runId, p_text: text }));
      return data === true;
    },
    async setSession(runId, sessionId) {
      const data = await runRpc(
        db().rpc("anw_op_run_session", { p_run_id: runId, p_session_id: sessionId }),
      );
      return data === true;
    },
    async finish(runId, state, reply, error) {
      const data = await runRpc(
        db().rpc("anw_op_run_finish", {
          p_run_id: runId,
          p_state: state,
          p_reply: reply,
          p_error: error,
        }),
      );
      return typeof data === "string" ? data : state;
    },
    async reset(diId, device) {
      const data = await runRpc(
        db().rpc("anw_op_runner_reset", { p_di_id: diId, p_device: device }),
      );
      return typeof data === "number" ? data : 0;
    },
    async heartbeat(diId, device) {
      await runRpc(db().rpc("anw_runner_heartbeat", { p_di_id: diId, p_device: device }));
    },
    async runLine(runId, device) {
      const data = await runRpc(db().rpc("anw_op_run_line", { p_run_id: runId, p_device: device }));
      return typeof data === "string" ? data : null;
    },
    async terminalClosed(runId, device) {
      await runRpc(db().rpc("anw_op_run_terminal_closed", { p_run_id: runId, p_device: device }));
    },
    async takeOver(runId, device) {
      const data = (await runRpc(
        db().rpc("anw_op_run_take_over", { p_run_id: runId, p_device: device }),
      )) as {
        session_id?: unknown;
        wake_id?: unknown;
        di_id?: unknown;
        use_project_folder?: unknown;
      } | null;
      if (
        typeof data?.session_id !== "string" ||
        typeof data.wake_id !== "string" ||
        typeof data.di_id !== "string"
      ) {
        throw new Error("This run can't be taken over.");
      }
      return {
        sessionId: data.session_id,
        wakeId: data.wake_id,
        diId: data.di_id,
        useProjectFolder: data.use_project_folder === true,
      };
    },
    watch(diId, onChange) {
      // Realtime reads through the subscriber's RLS (the D.I.'s own person).
      // Every (re)join reports a wake: one that arrived while the feed was
      // down is claimed then.
      runnerFeedSeq += 1;
      const channel = supabaseClient
        .channel(`anw-runner:${diId}:${runnerFeedSeq}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "anw_wakes", filter: `di_id=eq.${diId}` },
          () => onChange({ kind: "wake" }),
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "anw_runs", filter: `di_id=eq.${diId}` },
          (payload) => {
            const row = payload.new as { id?: unknown; state?: unknown } | null;
            if (typeof row?.id === "string" && typeof row.state === "string") {
              onChange({ kind: "run", runId: row.id, state: row.state });
            }
          },
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") onChange({ kind: "wake" });
        });
      return () => {
        void supabaseClient.removeChannel(channel);
      };
    },
  },
  handsOff: {
    async get(diId) {
      return handsOffFromJson(await runRpc(db().rpc("anw_di_hands_off", { p_di_id: diId })));
    },
    async setHandsOff(diId, on) {
      return handsOffFromJson(
        await runRpc(db().rpc("anw_op_di_set_hands_off", { p_di_id: diId, p_on: on })),
      );
    },
    async setLimits(diId, patch) {
      return handsOffFromJson(
        await runRpc(
          db().rpc("anw_op_di_set_settings", { p_di_id: diId, p_settings: limitsToJson(patch) }),
        ),
      );
    },
    async workspaceState(workspaceId) {
      return workspaceStateFromJson(
        await runRpc(db().rpc("anw_workspace_state_get", { p_workspace_id: workspaceId })),
      );
    },
    async setLeaseMinutes(workspaceId, minutes) {
      return workspaceStateFromJson(
        await runRpc(
          db().rpc("anw_op_set_lease_minutes", { p_workspace_id: workspaceId, p_minutes: minutes }),
        ),
      );
    },
    async pauseAll(workspaceId, paused) {
      return workspaceStateFromJson(
        await runRpc(
          db().rpc("anw_op_pause_all", { p_workspace_id: workspaceId, p_paused: paused }),
        ),
      );
    },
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

let runnerFeedSeq = 0;

/** DiLimits' fields by their settings keys (spec decision 27). */
const LIMIT_KEYS: Record<keyof DiLimits, string> = {
  scheduleMinutes: "schedule_minutes",
  summaryAt: "summary_at",
  maxWakesPerHour: "max_wakes_per_hour",
  maxSessionsPerDay: "max_sessions_per_day",
  maxThreadTurns: "max_thread_turns",
  runTimeoutMinutes: "run_timeout_minutes",
  cloudRunsPerDay: "cloud_runs_per_day",
  cloudMinGapMinutes: "cloud_min_gap_minutes",
};

/** The defaults of delegated_identities.settings, for a key the row lacks. */
export const DEFAULT_LIMITS: DiLimits = {
  scheduleMinutes: 15,
  summaryAt: "08:00",
  maxWakesPerHour: 8,
  maxSessionsPerDay: 100,
  maxThreadTurns: 20,
  runTimeoutMinutes: 20,
  cloudRunsPerDay: 10,
  cloudMinGapMinutes: 15,
};

/** A limits patch as the settings object anw_op_di_set_settings merges. */
export function limitsToJson(patch: Partial<DiLimits>): Record<string, unknown> {
  return Object.fromEntries(
    (Object.keys(patch) as (keyof DiLimits)[]).map((k) => [LIMIT_KEYS[k], patch[k]]),
  );
}

/** Hands-off state from anw_di_hands_off and the set ops' JSON (lax). */
export function handsOffFromJson(data: unknown): DiHandsOff {
  const o = objectOr(data);
  const s = objectOr(o.settings);
  const limits = { ...DEFAULT_LIMITS };
  for (const [field, key] of Object.entries(LIMIT_KEYS) as [keyof DiLimits, string][]) {
    const v = s[key];
    if (field === "summaryAt") {
      if (typeof v === "string") limits.summaryAt = v;
    } else if (typeof v === "number" && Number.isInteger(v)) {
      limits[field] = v;
    }
  }
  return {
    handsOff: o.hands_off === true,
    playbookNoteId: strOrNull(o.playbook_note_id),
    limits,
  };
}

/** The workspace's ANW state from anw_workspace_state_get's JSON (lax). */
export function workspaceStateFromJson(data: unknown): AnwWorkspaceState {
  const o = objectOr(data);
  return {
    leaseMinutes: typeof o.lease_minutes === "number" ? o.lease_minutes : 15,
    pausedAllAt: strOrNull(o.paused_all_at),
    canAdmin: o.can_admin === true,
  };
}

const POLICY_RANK = { answer: 0, propose: 1, act: 2 } as const;

/** The narrowest rule among the wake's messages from others; null when all are its person's. */
function othersPolicyOf(messages: unknown): "answer" | "propose" | "act" | null {
  let best: "answer" | "propose" | "act" | null = null;
  for (const m of rowsOf(messages)) {
    const p = m.policy;
    if (p !== "answer" && p !== "propose" && p !== "act") continue;
    if (best === null || POLICY_RANK[p] < POLICY_RANK[best]) best = p;
  }
  return best;
}

/** A claim from `anw_op_wake_claim`'s JSON; null for nothing (or anything unusable). */
export function wakeClaimFromJson(data: unknown): WakeClaim | null {
  if (!data || typeof data !== "object") return null;
  const o = data as JsonRow;
  if (
    typeof o.run_id !== "string" ||
    typeof o.wake_id !== "string" ||
    typeof o.di_id !== "string"
  ) {
    return null;
  }
  const timeout = Number(o.timeout_minutes);
  return {
    runId: o.run_id,
    wakeId: o.wake_id,
    diId: o.di_id,
    diName: typeof o.di_name === "string" ? o.di_name : "D.I.",
    threadRootId: strOrNull(o.thread_root_id),
    resumeSessionId: strOrNull(o.resume_session_id),
    timeoutMinutes: Number.isInteger(timeout) && timeout >= 1 && timeout <= 120 ? timeout : 20,
    fromPrincipal: o.from_principal === true,
    reason: isAnwWakeReason(o.reason) ? o.reason : undefined,
    handsOff: o.hands_off === true,
    playbook: strOrNull(o.playbook),
    playbookNoteId: strOrNull(o.playbook_note_id),
    othersPolicy: othersPolicyOf(o.messages),
    model: isDiModel(o.model) ? o.model : "auto",
    effort: isDiEffort(o.effort) ? o.effort : "auto",
  };
}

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

// What the Agents capsule counts and its card lists (DI21 a; specs/live-capsules.md
// assumption 3). Sessions reach the app through the shared Tasks store
// (`agent_sessions`, realtime and deltas), the same rows a task's agent line
// reads, so Live needs no read of its own. Pure: the screen edge ports it.
//
// What counts: your own sessions on tasks that aren't closed, working, needing
// you, ready or failed. Ready and Failed drop out once you open them (this
// device remembers, by the report: a new report brings one back) or when the
// task closes. Needs you stays until the agent stops needing you.

import { AGENT_LOUD_STATES, type AgentSessionState, isClosedTask } from "@contracts/vocabularies";

import type { AgentSession, AgentSessionLink } from "../spine/agent-session";
import type { AgentsInput } from "./live-words";

/** The card's groups, most urgent first (round 5, frame 2). */
export const AGENT_GROUPS = ["needs_you", "failed", "ready", "working"] as const;

/** The loud states that opening quiets: Ready and Failed, not Needs you. */
const QUIETED_BY_OPENING: readonly AgentSessionState[] = AGENT_LOUD_STATES.filter(
  (s) => s !== "needs_you",
);

/** One session in the card: its task, the agent and its note, its own link. */
export interface LiveAgentRow {
  id: string;
  taskId: string;
  taskTitle: string;
  agent: string;
  state: AgentSessionState;
  note: string | null;
  /** The agent's own link (a PR, its session), web addresses only. */
  link: AgentSessionLink | null;
  /** What "opened" remembers: this report of this session. */
  seenKey: string;
}

export interface LiveAgents {
  counts: AgentsInput;
  groups: { state: AgentSessionState; rows: LiveAgentRow[] }[];
}

/**
 * A session's report, as opening it is remembered. Not `updatedAt`: posting
 * the summary or sharing agent work touches it without a new report. Each
 * report (`tasks_op_agent_report`) either pushes the last line onto
 * `earlier` or starts a new run (`startedAt`), so those name the report.
 */
export function agentSeenKey(
  s: Pick<AgentSession, "id" | "state" | "startedAt" | "earlier">,
): string {
  return [s.id, s.startedAt, s.earlier[0]?.at ?? "", s.state].join("@");
}

/** Whether opening this row quiets it (Ready and Failed). */
export function quietedByOpening(state: AgentSessionState): boolean {
  return QUIETED_BY_OPENING.includes(state);
}

function webLink(links: readonly AgentSessionLink[]): AgentSessionLink | null {
  return links.find((l) => /^https?:\/\//i.test(l.url)) ?? null;
}

type TaskLike = { title: string; status: unknown };

/** Your sessions that count, grouped and counted, newest first in each group. */
export function liveAgents(
  sessions: readonly AgentSession[],
  input: {
    me: string | null;
    taskOf: (taskId: string) => TaskLike | null | undefined;
    seen: ReadonlySet<string>;
  },
): LiveAgents {
  const rows: LiveAgentRow[] = [];
  for (const s of input.me ? sessions : []) {
    if (s.userId !== input.me || s.deletedAt || s.stoppedAt) continue;
    const task = input.taskOf(s.taskId);
    if (!task || isClosedTask(task)) continue;
    const seenKey = agentSeenKey(s);
    if (quietedByOpening(s.state) && input.seen.has(seenKey)) continue;
    rows.push({
      id: s.id,
      taskId: s.taskId,
      taskTitle: task.title.trim() || "Untitled",
      agent: s.agent,
      state: s.state,
      note: s.note?.trim() || null,
      link: webLink(s.links),
      seenKey,
    });
  }
  // Newest report first; the id settles a tie, so every surface lists alike.
  const updated = new Map(sessions.map((s) => [s.id, s.updatedAt]));
  rows.sort((a, b) => {
    const ua = updated.get(a.id) ?? "";
    const ub = updated.get(b.id) ?? "";
    if (ua !== ub) return ua < ub ? 1 : -1;
    return a.id < b.id ? -1 : 1;
  });
  const groups = AGENT_GROUPS.map((state) => ({
    state,
    rows: rows.filter((r) => r.state === state),
  })).filter((g) => g.rows.length > 0);
  const count = (state: AgentSessionState) => rows.filter((r) => r.state === state).length;
  return {
    counts: {
      needsYou: count("needs_you"),
      failed: count("failed"),
      ready: count("ready"),
      working: count("working"),
    },
    groups,
  };
}

import { describe, expect, it } from "@rstest/core";

import type { AgentSession } from "../spine/agent-session";
import { agentSeenKey, liveAgents } from "./live-agents";

const ME = "u-me";

let seq = 0;
function session(over: Partial<AgentSession> = {}): AgentSession {
  seq += 1;
  return {
    id: `s${seq}`,
    workspaceId: "ws-1",
    taskId: "t-open",
    userId: ME,
    agent: "Claude",
    state: "working",
    note: null,
    step: null,
    steps: null,
    links: [],
    earlier: [],
    summaryAt: null,
    summaryPostedAt: null,
    startedAt: "2026-12-01T09:00:00Z",
    updatedAt: `2026-12-01T09:${String(seq).padStart(2, "0")}:00Z`,
    stoppedAt: null,
    deletedAt: null,
    ...over,
  };
}

const TASKS: Record<string, { title: string; status: string }> = {
  "t-open": { title: "Write tests", status: "todo" },
  "t-two": { title: "Ship the brief", status: "in_progress" },
  "t-done": { title: "Old work", status: "done" },
};
const taskOf = (id: string) => TASKS[id] ?? null;

describe("liveAgents (AC2, DI21 a)", () => {
  it("counts your own sessions on open tasks, by state", () => {
    const sessions = [
      session({ state: "needs_you", note: "Which branch?" }),
      session({ state: "needs_you", taskId: "t-two" }),
      session({ state: "failed" }),
      session({ state: "ready" }),
      session({ state: "working", note: "Writing tests" }),
      // Never counted: a teammate's, a closed task's, a task this device doesn't
      // hold, a deleted one, a stopped one (its key was revoked).
      session({ state: "needs_you", userId: "someone-else" }),
      session({ state: "needs_you", taskId: "t-done" }),
      session({ state: "needs_you", taskId: "t-gone" }),
      session({ state: "needs_you", deletedAt: "2026-12-01T09:30:00Z" }),
      session({ state: "needs_you", stoppedAt: "2026-12-01T09:30:00Z" }),
    ];
    const live = liveAgents(sessions, { me: ME, taskOf, seen: new Set() });
    expect(live.counts).toEqual({ needsYou: 2, failed: 1, ready: 1, working: 1 });

    // Grouped Needs you, Failed, Ready, Working; one row per session.
    expect(live.groups.map((g) => g.state)).toEqual(["needs_you", "failed", "ready", "working"]);
    expect(live.groups[0].rows.map((r) => r.taskTitle)).toEqual(["Ship the brief", "Write tests"]);
    expect(live.groups[0].rows[1]).toMatchObject({
      taskId: "t-open",
      agent: "Claude",
      note: "Which branch?",
      link: null,
    });
    expect(liveAgents([], { me: ME, taskOf, seen: new Set() })).toEqual({
      counts: { needsYou: 0, failed: 0, ready: 0, working: 0 },
      groups: [],
    });
    expect(liveAgents(sessions, { me: null, taskOf, seen: new Set() }).groups).toEqual([]);
  });

  it("drops Ready and Failed once opened, until they report again", () => {
    const ready = session({ state: "ready" });
    const failed = session({ state: "failed" });
    const needs = session({ state: "needs_you" });
    const seen = new Set([agentSeenKey(ready), agentSeenKey(failed), agentSeenKey(needs)]);
    const live = liveAgents([ready, failed, needs], { me: ME, taskOf, seen });
    // Needs you stays until it stops needing you.
    expect(live.counts).toEqual({ needsYou: 1, failed: 0, ready: 0, working: 0 });
    // A write that isn't a report (posting the summary, sharing agent work)
    // touches updatedAt only: it stays quiet.
    const touched = {
      ...ready,
      updatedAt: "2026-12-01T11:00:00Z",
      summaryPostedAt: "2026-12-01T11:00:00Z",
    };
    expect(liveAgents([touched], { me: ME, taskOf, seen }).counts.ready).toBe(0);
    // A new report pushes the last line onto `earlier`: it comes back.
    const again: AgentSession = {
      ...ready,
      updatedAt: "2026-12-01T11:05:00Z",
      earlier: [{ at: ready.updatedAt, state: "ready", note: null }],
    };
    expect(liveAgents([again], { me: ME, taskOf, seen }).counts.ready).toBe(1);
    // So does a new run (it starts over, its earlier lines cleared).
    const rerun: AgentSession = { ...ready, startedAt: "2026-12-01T12:00:00Z" };
    expect(liveAgents([rerun], { me: ME, taskOf, seen }).counts.ready).toBe(1);
  });

  it("offers the agent's own link only when it's a web address", () => {
    const pr = session({ links: [{ url: "https://github.com/o/r/pull/42", label: "PR #42" }] });
    const bad = session({ links: [{ url: "javascript:alert(1)" }] });
    const rows = liveAgents([pr, bad], { me: ME, taskOf, seen: new Set() }).groups[0].rows;
    expect(rows.find((r) => r.id === pr.id)?.link).toEqual({
      url: "https://github.com/o/r/pull/42",
      label: "PR #42",
    });
    expect(rows.find((r) => r.id === bad.id)?.link).toBeNull();
  });
});

import { describe, expect, it } from "@rstest/core";

import { claimAndStart, parseStreamLine, progressPhrase, type RunnerPorts, type WakeClaim } from "./runner";

const CLAIM: WakeClaim = {
  runId: "r1", wakeId: "w1", diId: "d1", diName: "D.I. Maciej", threadRootId: "t1",
  resumeSessionId: null, timeoutMinutes: 20,
};

function ports(claims: (WakeClaim | null)[], opts: { running?: boolean; startFails?: boolean } = {}) {
  const calls: string[] = [];
  let t = 0;
  const p: RunnerPorts & { calls: string[]; tick(ms: number): void } = {
    calls,
    tick: (ms) => { t += ms; },
    now: () => t,
    claim: async (di, dev) => { calls.push(`claim ${di} ${dev}`); return claims.shift() ?? null; },
    start: async (c, prompt) => {
      calls.push(`start ${c.resumeSessionId ?? "new"} ${prompt.includes("D.I. Maciej")}`);
      if (opts.startFails) throw new Error("Claude Code isn't installed on this computer.");
    },
    progress: async (id, text) => { calls.push(`progress ${text}`); return opts.running ?? true; },
    setSession: async (id, s) => { calls.push(`session ${s}`); },
    finish: async (id, state, reply, error) => { calls.push(`finish ${state} ${reply} ${error}`); return state; },
    stop: async (id) => { calls.push(`stop ${id}`); },
  };
  return p;
}

const tool = (name: string, input: object = {}) =>
  JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });

describe("runner", () => {
  it("a wake claims once, starts or resumes, streams progress", async () => {
    const p = ports([CLAIM, null]);
    const got = await claimAndStart(p, "d1", "Mac");
    expect(got).not.toBeNull();
    expect(await claimAndStart(p, "d1", "Mac")).toBeNull();
    expect(p.calls.filter((c) => c.startsWith("claim"))).toHaveLength(2);
    expect(p.calls).toContain("start new true");

    const run = got!.run;
    await run.line(JSON.stringify({ type: "system", subtype: "init", session_id: "s-123" }));
    await run.line(tool("mcp__moduo__tasks_list"));
    p.tick(1000);
    await run.line(tool("mcp__moduo__tasks_get", { ref: "NT-34" })); // within 3 s: not sent
    p.tick(3000);
    await run.line(tool("mcp__moduo__notes_create"));
    await run.line(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done: NT-34 is on track." }));
    expect(await run.exit(0, false)).toBe("done");
    expect(p.calls).toEqual(expect.arrayContaining([
      "session s-123",
      "progress Reading tasks",
      "progress Reading tasks · Reading NT-34 · Writing a note",
      "finish done Done: NT-34 is on track. null",
    ]));
    expect(p.calls.filter((c) => c.startsWith("progress"))).toHaveLength(2);

    // A follow-up resumes the thread's session.
    const p2 = ports([{ ...CLAIM, resumeSessionId: "s-123" }]);
    await claimAndStart(p2, "d1", "Mac");
    expect(p2.calls).toContain("start s-123 true");
  });

  it("no second reply when the D.I. answered through chat_reply; timeout and stop fail the run", async () => {
    const p = ports([CLAIM, CLAIM]);
    const a = (await claimAndStart(p, "d1", "Mac"))!.run;
    await a.line(tool("mcp__moduo__chat_reply", { body: "hi" }));
    await a.line(JSON.stringify({ type: "result", subtype: "success", result: "hi" }));
    await a.exit(0, false);
    expect(p.calls).toContain("finish done null null");
    const b = (await claimAndStart(p, "d1", "Mac"))!.run;
    expect(await b.exit(null, true)).toBe("failed");
    expect(p.calls).toContain("finish failed null stopped after 20 minutes");

    const stopped = ports([CLAIM], { running: false });
    const c = (await claimAndStart(stopped, "d1", "Mac"))!.run;
    await c.line(tool("mcp__moduo__tasks_list"));
    expect(stopped.calls).toContain("stop r1");
  });

  it("a start that fails says why", async () => {
    const p = ports([CLAIM], { startFails: true });
    expect(await claimAndStart(p, "d1", "Mac")).toBeNull();
    expect(p.calls).toContain("finish failed null Claude Code isn't installed on this computer.");
  });

  it("maps only Moduo tools to phrases and ignores junk lines", () => {
    expect(progressPhrase("Bash")).toBeNull();
    expect(progressPhrase("mcp__moduo__tasks_list")).toBe("Reading tasks");
    expect(parseStreamLine("not json")).toEqual({ kind: "other" });
    expect(parseStreamLine(JSON.stringify({ type: "result", subtype: "error_max_turns" }))).toMatchObject({ isError: true });
  });
});

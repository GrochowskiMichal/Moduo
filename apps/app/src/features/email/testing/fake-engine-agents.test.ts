// MV4-11: the agents' queue on the fixture engine (specs/mail-v4.md §13, decision 15,
// AC61, Edge cases "Agent action on a conversation you since moved" and "Agent asked
// while your computer was off").

import { describe, expect, it } from "@rstest/core";

import { mailViewKey } from "@/lib/runtime.types.mail-engine";

import { agentLineText } from "../v4/agents-model";
import { createFakeMailEngine, type MailFixtureScenario } from "./fake-engine";
import { fakeAgentsOf } from "./fake-engine-agents";
import { V4_NOW_MS } from "./v4-fixture";

const make = (...extra: MailFixtureScenario[]) =>
  createFakeMailEngine({ scenario: ["v4", ...extra], now: () => V4_NOW_MS });

type Engine = ReturnType<typeof make>;

const line = async (engine: Engine) => {
  const f = await engine.agentActions!();
  return agentLineText(f.actions, f.seenAtMs, V4_NOW_MS);
};
const inbox = async (engine: Engine) =>
  (await engine.listThreads({ view: { kind: "unified", role: "inbox" }, limit: 500 })).rows.map(
    (r) => r.threadId,
  );
const snoozed = async (engine: Engine) =>
  (await engine.listThreads({ view: { kind: "snoozed" }, limit: 500 })).rows.map((r) => r.threadId);

describe("the agents' queue (MV4-11)", () => {
  it("the v4 world has Claude's earlier link on Ana's conversation, already seen", async () => {
    const engine = make();
    expect(await line(engine)).toBeNull();
    const t1 = await engine.agentActions!({ threadId: "v4:t1" });
    expect(t1.actions.map((a) => a.kind)).toEqual(["link"]);
    expect(t1.actions[0]?.target).toBe("Fjordline, Spring");
    // With `agents`, the pin `#agents-history` draws, before you last looked at 9:00.
    const agents = await make("agents").agentActions!({ threadId: "v4:t1" });
    expect(agents.actions.map((a) => a.kind)).toEqual(["pin", "link"]);
  });

  it("`agents` applies the twelve since 9:00 as Mail opens, as `#agents` words them", async () => {
    const engine = make("agents");
    expect(await line(engine)).toBe(
      "Claude did 12 things since 9:00: 7 Done, 3 snoozed, 2 linked, 1 draft",
    );
    const live = await inbox(engine);
    for (let i = 1; i <= 10; i++) expect(live).not.toContain(`v4:ag${i}`);
    expect(await snoozed(engine)).toEqual(expect.arrayContaining(["v4:ag8", "v4:ag9", "v4:ag10"]));
    expect((await engine.getThread("v4:t2"))?.row.agentDraftBy).toBe("Claude");
    expect((await engine.getThread("v4:d1"))?.row.agentDraftBy).toBe("Claude");
  });

  it("a send is refused and never applied or counted (agents never send)", async () => {
    const engine = make("agents");
    const lab = fakeAgentsOf(engine)!;
    expect(lab.refused.map((r) => r.id)).toEqual(["ag-send"]);
    const f = await engine.agentActions!();
    expect(f.actions.map((a) => a.kind)).not.toContain("send");
    lab.queue({ id: "x", agent: "Claude", kind: "send", threadId: "v4:t1", askedAtMs: V4_NOW_MS });
    lab.drain();
    expect((await engine.agentActions!()).actions).toHaveLength(f.actions.length);
    expect(lab.refused.at(-1)).toEqual({ id: "x", reason: "Agents can't send email." });
  });

  it("your move wins: a conversation you moved after Claude asked stays, and isn't counted", async () => {
    const engine = make("agentsMoved");
    expect(fakeAgentsOf(engine)?.skipped).toEqual(["ag-d1"]);
    expect(await line(engine)).toBe(
      "Claude did 11 things since 9:00: 6 Done, 3 snoozed, 2 linked, 1 draft",
    );
    const aside = await engine.listThreads({ view: { kind: "set_aside" }, limit: 100 });
    expect(aside.rows.map((r) => r.threadId)).toContain("v4:ag1");
  });

  it("requests made while the computer was off apply on open, since you last looked", async () => {
    const engine = make("agentsOff");
    expect(await line(engine)).toBe("Claude did 4 things since yesterday 18:20: 3 Done, 1 snoozed");
  });

  it("looking hides the line until the next applied request", async () => {
    const engine = make("agents");
    await engine.markAgentActionsSeen!((await engine.agentActions!()).actions.map((a) => a.id));
    expect(await line(engine)).toBeNull();
    const lab = fakeAgentsOf(engine)!;
    lab.queue({ id: "p", agent: "Claude", kind: "pin", threadId: "v4:t3", askedAtMs: V4_NOW_MS });
    lab.drain();
    expect(await line(engine)).toBe("Claude did 1 thing since 15:00: 1 pinned");
  });

  it("the line counts in neither the Inbox's count nor the badge", async () => {
    const base = make();
    const agents = make("agents");
    const counts = async (e: Engine) => {
      const c = await e.counts();
      return [c.badge, c.byViewKey[mailViewKey({ kind: "unified", role: "inbox" })]];
    };
    expect(await counts(agents)).toEqual(await counts(base));
    await agents.markAgentActionsSeen!((await agents.agentActions!()).actions.map((a) => a.id));
    expect(await counts(agents)).toEqual(await counts(base));
  });

  it("Undo puts back what Claude changed, but leaves what you've moved since", async () => {
    const engine = make("agents");
    const f = await engine.agentActions!();
    await engine.applyOp({ kind: "done", threadIds: ["v4:ag8"] });
    const { undone } = await engine.undoAgentActions!(f.actions.map((a) => a.id));
    expect(undone).not.toContain("ag-s1");
    expect(undone).toHaveLength(f.actions.length - 1);
    const live = await inbox(engine);
    for (let i = 1; i <= 7; i++) expect(live).toContain(`v4:ag${i}`);
    expect(live).toContain("v4:ag9");
    expect(live).not.toContain("v4:ag8");
    expect((await engine.getThread("v4:t2"))?.row.agentDraftBy ?? null).toBeNull();
    expect((await engine.agentActions!()).actions.map((a) => a.id)).toEqual(["ag-s1"]);
  });

  it("marking seen covers only the ids shown: a request applied meanwhile still shows", async () => {
    const engine = make("agents");
    const shown = (await engine.agentActions!()).actions.map((a) => a.id);
    const lab = fakeAgentsOf(engine)!;
    lab.queue({
      id: "late",
      agent: "Claude",
      kind: "pin",
      threadId: "v4:t3",
      askedAtMs: V4_NOW_MS,
    });
    lab.drain();
    await engine.markAgentActionsSeen!(shown);
    expect((await engine.agentActions!()).actions.map((a) => a.id)).toEqual(["late"]);
  });

  it("Undo of a Done on a set-aside conversation puts it back in Set aside", async () => {
    const engine = make();
    const lab = fakeAgentsOf(engine)!;
    lab.queue({ id: "sa", agent: "Claude", kind: "done", threadId: "v4:a1", askedAtMs: V4_NOW_MS });
    lab.drain();
    const aside = async () =>
      (await engine.listThreads({ view: { kind: "set_aside" }, limit: 100 })).rows.map(
        (r) => r.threadId,
      );
    expect(await aside()).not.toContain("v4:a1");
    await engine.undoAgentActions!(["sa"]);
    expect(await aside()).toContain("v4:a1");
  });

  it("agents read bodies only where the account allows it, off by default", async () => {
    const engine = make("agents");
    const accounts = await engine.listAccounts();
    expect(accounts.length).toBeGreaterThan(1);
    expect(accounts.every((a) => a.agentsReadBodies === false)).toBe(true);
    const lab = fakeAgentsOf(engine)!;
    expect(lab.agentRead("v4:t1")?.body).toBeNull();
    expect(lab.agentRead("v4:t1")?.subject).toContain("Spring campaign");
    lab.setReadBodies("acc-northwind", true);
    expect(lab.agentRead("v4:t1")?.body).toContain("Thanks, Ana");
    const after = await engine.listAccounts();
    expect(after.find((a) => a.id === "acc-northwind")?.agentsReadBodies).toBe(true);
    expect(after.find((a) => a.id === "acc-home")?.agentsReadBodies).toBe(false);
  });

  it("only the v4 world has the queue", async () => {
    const engine = createFakeMailEngine({ now: () => V4_NOW_MS });
    expect(engine.agentActions).toBeUndefined();
    expect(fakeAgentsOf(engine)).toBeNull();
  });
});

// ANW-11 (specs/anw-v1.md decisions 12–14; AC16, AC17): the anw_ask and
// anw_question tools. Who may be asked, the answer and the due reaper live in
// SQL (anw_questions.test.sql); the tools pass the key's workspace and the
// arguments, and give the D.I. the question back in one shape.

import { describe, expect, it, rs } from "@rstest/core";

// tasks.ts pulls rrule from esm.sh, which only Deno can load; nothing here uses it.
rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

import { anwConnectorModule } from "./modules/anw.ts";
import { type KeyContext, type ToolContext, toolsForKey } from "./registry.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const ITEM = "44444444-4444-4444-8444-444444444444";
const MEMBER = "55555555-5555-4555-8555-555555555555";
const Q = "66666666-6666-4666-8666-666666666666";

const key = (features: string[]): KeyContext =>
  ({ id: "key-1", workspaceId: WS, name: "D.I.", createdBy: "u-1", scopes: { chat: "edit" }, features }) as KeyContext;

const ROW = {
  id: Q,
  workspace_id: WS,
  di_id: "d-1",
  asked_by: "u-1",
  addressed_to: MEMBER,
  entity_type: "task",
  entity_id: ITEM,
  question: "Which day?",
  options: ["Friday", "Monday"],
  default_option: 2,
  due_at: "2026-12-02T09:00:00+00:00",
  state: "answered",
  answer: "Monday",
  answer_option: 2,
  answered_by: MEMBER,
  answered_at: "2026-12-01T10:00:00+00:00",
  message_id: "m-1",
  created_at: "2026-12-01T09:00:00+00:00",
};

function ctxWith(answer: { data: unknown; error: unknown }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return Promise.resolve(answer);
    },
  };
  return { ctx: { key: key(["anw"]), db } as unknown as ToolContext, calls };
}

const tool = (name: string) => {
  const t = anwConnectorModule.tools.find((x) => x.name === name);
  if (!t) throw new Error(`${name} is not registered`);
  return t;
};

describe("anw_ask and anw_question (ANW-11)", () => {
  it("are offered only where ANW is on; ask writes, question reads", () => {
    for (const name of ["anw_ask", "anw_question"]) {
      expect(toolsForKey(key(["anw"])).some((t) => t.name === name)).toBe(true);
      expect(toolsForKey(key([])).some((t) => t.name === name)).toBe(false);
    }
    expect(tool("anw_ask").access).toBe("edit");
    expect(tool("anw_question").hints).toBe("read");
  });

  it("anw_ask needs Chat: Edit, which a D.I.'s Chat mandate doesn't cap; anw_question needs Chat: View", () => {
    const listed = (k: KeyContext) => toolsForKey(k).map((t) => t.name);
    const withChat = (chat: string, di?: KeyContext["di"]) => ({ ...key(["anw"]), scopes: { chat }, di }) as KeyContext;
    const watching = {
      id: "di-1",
      name: "D.I. Mike",
      person: "Mike",
      state: "active" as const,
      mandate: { tasks: "pencil", calendar: "pencil", notes: "watch", contacts: "watch", chat: "watch" },
    };
    expect(listed(withChat("edit"))).toContain("anw_ask");
    expect(listed(withChat("view"))).not.toContain("anw_ask");
    // A Watch D.I.'s scopes are capped to Chat: View; it still asks in its channel.
    expect(listed(withChat("view", watching))).toContain("anw_ask");
    expect(listed(withChat("none", watching))).not.toContain("anw_ask");
    expect(listed(withChat("view", { ...watching, state: "paused" }))).not.toContain("anw_ask");
    expect(listed(withChat("view"))).toContain("anw_question");
    expect(listed(withChat("none"))).not.toContain("anw_question");
  });

  it("anw_ask sends the question with only what was given", async () => {
    const { ctx, calls } = ctxWith({ data: { ...ROW, state: "open", answer: null, answer_option: null }, error: null });
    const out = (await tool("anw_ask").handler(
      {
        question: " Which day? ",
        addressed_to: MEMBER,
        options: ["Friday", "Monday"],
        default_option: 2,
        due_at: "2026-12-02T09:00:00Z",
        entity_type: "task",
        entity_id: ITEM,
      },
      ctx,
    )) as { question: Record<string, unknown> };
    expect(calls).toEqual([
      {
        fn: "anw_op_ask",
        args: {
          p_workspace_id: WS,
          p_question: "Which day?",
          p_addressed_to: MEMBER,
          p_options: ["Friday", "Monday"],
          p_default_option: 2,
          p_due_at: "2026-12-02T09:00:00Z",
          p_entity_type: "task",
          p_entity_id: ITEM,
        },
      },
    ]);
    expect(out.question).toMatchObject({ id: Q, state: "open", about: { type: "task", id: ITEM } });

    await tool("anw_ask").handler({ question: "Ship tonight?" }, ctx);
    expect(calls[1].args).toEqual({ p_workspace_id: WS, p_question: "Ship tonight?" });
  });

  it("anw_ask refuses malformed arguments before calling the server", async () => {
    const { ctx, calls } = ctxWith({ data: ROW, error: null });
    const ask = tool("anw_ask").handler;
    await expect(ask({}, ctx)).rejects.toThrow(/question/);
    await expect(ask({ question: "Q", addressed_to: "Nora" }, ctx)).rejects.toThrow(/addressed_to/);
    await expect(ask({ question: "Q", entity_type: "task" }, ctx)).rejects.toThrow(/entity_type and entity_id/);
    await expect(ask({ question: "Q", options: "a, b" }, ctx)).rejects.toThrow(/options/);
    await expect(ask({ question: "Q", options: ["a", "b"], default_option: "b" }, ctx)).rejects.toThrow(/default_option/);
    await expect(ask({ question: "Q", due_at: "soon" }, ctx)).rejects.toThrow(/due_at/);
    expect(calls).toEqual([]);
  });

  it("anw_question reads the answer, and passes refusals on in the server's words", async () => {
    const { ctx, calls } = ctxWith({ data: ROW, error: null });
    const out = (await tool("anw_question").handler({ question_id: Q }, ctx)) as { question: Record<string, unknown> };
    expect(calls).toEqual([{ fn: "anw_question", args: { p_workspace_id: WS, p_id: Q } }]);
    expect(out.question).toMatchObject({
      state: "answered",
      answer: "Monday",
      answer_option: 2,
      answered_by: MEMBER,
      options: ["Friday", "Monday"],
    });
    const refused = ctxWith({ data: null, error: { code: "P0002", message: "That question isn't there." } });
    await expect(tool("anw_question").handler({ question_id: Q }, refused.ctx)).rejects.toThrow(
      "That question isn't there.",
    );
    await expect(tool("anw_question").handler({ question_id: "nope" }, refused.ctx)).rejects.toThrow(/question_id/);
  });
});

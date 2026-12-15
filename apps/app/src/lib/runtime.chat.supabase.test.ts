import { describe, expect, it } from "@rstest/core";

import { chatRuntimeOn, q } from "./runtime.chat.supabase";

describe("q, a quoted key in a PostgREST logic tree", () => {
  it("keeps `:` and `.` inside the quotes", () => {
    expect(q("2026-10-19T09:00:00.000Z")).toBe('"2026-10-19T09:00:00.000Z"');
  });

  it("escapes quotes and backslashes, backslashes first", () => {
    expect(q('a"b')).toBe('"a\\"b"');
    // A trailing backslash must not escape the closing quote.
    expect(q("a\\")).toBe('"a\\\\"');
    expect(q('\\"),id.gt.0')).toBe('"\\\\\\"),id.gt.0"');
  });
});

describe("search, days you picked (CF-9)", () => {
  function recording() {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const db = {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args });
        return { data: [], error: null };
      },
    };
    return { calls, chat: chatRuntimeOn(() => db as never) };
  }

  it("the first page ends at the range's end, strictly older (no key id)", async () => {
    const { calls, chat } = recording();
    await chat.search({
      workspaceId: "w",
      query: "deck",
      after: "2026-11-01T00:00:00.000Z",
      until: "2026-12-01T00:00:00.000Z",
    });
    expect(calls[0]?.fn).toBe("chat_search");
    expect(calls[0]?.args).toMatchObject({
      p_after: "2026-11-01T00:00:00.000Z",
      p_before: "2026-12-01T00:00:00.000Z",
      p_before_id: null,
    });
  });

  it("a later page goes on from its key, which is always older than the end", async () => {
    const { calls, chat } = recording();
    await chat.search({
      workspaceId: "w",
      query: "deck",
      until: "2026-12-01T00:00:00.000Z",
      before: { createdAt: "2026-11-20T10:00:00.000Z", messageId: "m9" },
    });
    expect(calls[0]?.args).toMatchObject({
      p_before: "2026-11-20T10:00:00.000Z",
      p_before_id: "m9",
    });
  });
});

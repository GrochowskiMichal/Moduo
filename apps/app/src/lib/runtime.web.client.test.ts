import { describe, expect, it, rs } from "@rstest/core";
// DP-0 (specs/data-plane.md AC1, AC4): the browser's Supabase client never
// retries a request by itself. postgrest-js retried every GET three times on a
// 503/520, which tripled a request storm while the API was overloaded; the
// app's own sync decides when to try again.

const seen = rs.hoisted(() => ({ options: null as unknown }));

rs.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, _key: string, options: unknown) => {
    seen.options = options;
    return {
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    };
  },
}));

import "./runtime.web.client";

describe("the browser's Supabase client (DP-0)", () => {
  it("no automatic retries", () => {
    expect((seen.options as { db?: { retry?: boolean } } | null)?.db?.retry).toBe(false);
  });
});

describe("the browser's Supabase client (DP-1, AC3)", () => {
  it("REST requests go through the limiter: never more than 4 in flight", async () => {
    const { SUPABASE_URL } = await import("./runtime.web.client");
    const clientFetch = (seen.options as { global?: { fetch?: typeof fetch } } | null)?.global
      ?.fetch;
    expect(clientFetch).toBeTypeOf("function");
    const answers: (() => void)[] = [];
    const network = rs
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        () =>
          new Promise<Response>((resolve) =>
            answers.push(() => resolve(new Response("[]", { status: 200 }))),
          ),
      );
    try {
      const all = Array.from({ length: 6 }, (_, i) =>
        clientFetch!(`${SUPABASE_URL}/rest/v1/tasks?select=id&n=${i}`),
      );
      await new Promise((r) => setTimeout(r, 0));
      expect(network).toHaveBeenCalledTimes(4);
      while (answers.length > 0) {
        answers.shift()!();
        await new Promise((r) => setTimeout(r, 0));
      }
      await Promise.all(all);
      expect(network).toHaveBeenCalledTimes(6);
    } finally {
      network.mockRestore();
    }
  });
});

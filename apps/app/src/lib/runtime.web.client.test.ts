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

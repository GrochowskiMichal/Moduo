// The invite preview (AO-S2) goes through the workspace-invite-preview Edge
// Function with the token in the body, and never throws: a failed read is
// `unavailable`, so the join page falls back to I1 without the context card.
// Runs the real runtime over a stand-in for the Supabase client.

import { beforeEach, describe, expect, it, rs } from "@rstest/core";

const h = rs.hoisted(() => ({
  calls: [] as { name: string; options: unknown }[],
  answer: { data: null, error: null } as { data: unknown; error: unknown } | Error,
}));

rs.mock("@supabase/supabase-js", () => {
  const noop = () => ({ data: { subscription: { unsubscribe() {} } } });
  const functions = {
    invoke: async (name: string, options: unknown) => {
      h.calls.push({ name, options });
      if (h.answer instanceof Error) throw h.answer;
      return h.answer;
    },
  };
  const client = new Proxy(
    { functions, auth: new Proxy({}, { get: () => noop }) },
    { get: (t, p) => (t as never)[p] ?? noop },
  );
  return { createClient: () => client };
});

import { webRuntime } from "./runtime.web";

describe("previewInvite", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.answer = { data: null, error: null };
  });

  it("asks the Edge Function with the trimmed token in the body", async () => {
    h.answer = {
      data: {
        state: "valid",
        workspace_name: "Northwind Studio",
        inviter_name: "Jamie Ross",
        role_name: "Member",
        role_key: "member",
        email: "tom@becker.studio",
      },
      error: null,
    };
    const preview = await webRuntime.workspace.previewInvite("  ab+cd/ef==\n");
    expect(h.calls).toEqual([
      { name: "workspace-invite-preview", options: { body: { token: "ab+cd/ef==" } } },
    ]);
    expect(preview).toEqual({
      state: "valid",
      workspaceName: "Northwind Studio",
      inviterName: "Jamie Ross",
      roleName: "Member",
      roleKey: "member",
      email: "tom@becker.studio",
    });
  });

  it("passes the server's states through", async () => {
    h.answer = {
      data: {
        state: "other_address",
        workspace_name: "Northwind Studio",
        inviter_name: null,
        email_hint: "t•••@becker.studio",
      },
      error: null,
    };
    expect(await webRuntime.workspace.previewInvite("t")).toEqual({
      state: "other_address",
      workspaceName: "Northwind Studio",
      inviterName: null,
      maskedEmail: "t•••@becker.studio",
    });
    h.answer = { data: { state: "rate_limited" }, error: null };
    expect(await webRuntime.workspace.previewInvite("t")).toEqual({ state: "rate_limited" });
  });

  it("answers unavailable when the function fails, isn't deployed, or the network throws", async () => {
    h.answer = { data: null, error: new Error("Edge Function returned a non-2xx status code") };
    expect(await webRuntime.workspace.previewInvite("t")).toEqual({ state: "unavailable" });
    h.answer = new Error("Failed to fetch");
    expect(await webRuntime.workspace.previewInvite("t")).toEqual({ state: "unavailable" });
    h.answer = { data: "<html>404</html>", error: null };
    expect(await webRuntime.workspace.previewInvite("t")).toEqual({ state: "unavailable" });
  });
});

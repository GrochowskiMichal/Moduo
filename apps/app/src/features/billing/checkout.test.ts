// AO-S1 · The app's side of start-trial: who it's for goes in the body, the
// answer comes back checked, and the first-sign-in latch only sticks once the
// answer is final (a joiner without a workspace of their own is asked again).

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";

rs.mock("../../lib/runtime.web.client", () => ({ SUPABASE_URL: "https://example.supabase.co" }));

const { ensureTrial, startTrial } = await import("./checkout");

const fetchMock = rs.fn();

function answer(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  fetchMock.mockReset();
  rs.spyOn(globalThis, "fetch").mockImplementation(fetchMock);
});

afterEach(() => {
  rs.restoreAllMocks();
});

describe("startTrial", () => {
  it("sends who it's for and returns the answer", async () => {
    answer({
      started: true,
      state: "trialing",
      plan: "team",
      trial_ends_at: "2026-12-15T00:00:00.000Z",
    });
    const res = await startTrial("token", "team");
    expect(res).toMatchObject({ started: true, state: "trialing", plan: "team" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://example.supabase.co/functions/v1/start-trial");
    expect(JSON.parse(String(init.body))).toEqual({ madeFor: "team" });
  });

  it("sends an empty body without an answer", async () => {
    answer({
      started: false,
      reason: "founder",
      state: "founder",
      plan: "founder",
      trial_ends_at: null,
    });
    await startTrial("token");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({});
  });

  it("returns null without a session, on an error, or on an answer it can't read", async () => {
    expect(await startTrial(null, "solo")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    answer({ error: "boom" }, 500);
    expect(await startTrial("token", "solo")).toBeNull();
    answer({ started: true, state: "on_fire", plan: "pro", trial_ends_at: null });
    expect(await startTrial("token", "solo")).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await startTrial("token", "solo")).toBeNull();
  });
});

describe("ensureTrial (the first-sign-in latch)", () => {
  it("settles on a start, a founder or an earlier plan", async () => {
    answer({ started: true, state: "trialing", plan: "pro", trial_ends_at: null });
    expect(await ensureTrial("token")).toBe(true);
    answer({
      started: false,
      reason: "already_had_subscription",
      state: "trial_used",
      plan: "free",
      trial_ends_at: null,
    });
    expect(await ensureTrial("token")).toBe(true);
  });

  it("doesn't settle for a joiner without a workspace of their own, or a failed call", async () => {
    answer({
      started: false,
      reason: "no_workspace",
      state: "trial_available",
      plan: "free",
      trial_ends_at: null,
    });
    expect(await ensureTrial("token")).toBe(false);
    answer({ error: "boom" }, 500);
    expect(await ensureTrial("token")).toBe(false);
  });

  it("sends who it's for when onboarding asked, so a retry keeps that plan (AO-5)", async () => {
    answer({ started: true, state: "trialing", plan: "team", trial_ends_at: null });
    expect(await ensureTrial("token", "team")).toBe(true);
    const init = fetchMock.mock.calls.at(-1)?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({ madeFor: "team" });
  });
});

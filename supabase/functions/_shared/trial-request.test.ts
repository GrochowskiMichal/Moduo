// AO-S1 · start-trial's request and answer: the trial follows who it's for,
// and a person who already had a plan gets the state for onboarding's last line.
import { describe, expect, it } from "@rstest/core";

import { MADE_FOR_ANSWERS, TEAM_TRIAL_SEATS } from "./contracts/vocabularies.ts";
import {
  answerBeforeStripe,
  isIdempotencyConflict,
  stateFromProfile,
  stateFromSubscriptions,
  trialIdempotencyKey,
  trialMetadata,
  trialRequest,
} from "./trial-request.ts";

describe("trialRequest", () => {
  it("starts Pro for just me, Duo for two and Team for a team (call 25a)", () => {
    expect(trialRequest({ madeFor: "solo" })).toMatchObject({ plan: "pro", lookupKey: "pro_monthly", quantity: 1 });
    expect(trialRequest({ madeFor: "duo" })).toMatchObject({ plan: "duo", lookupKey: "duo_monthly", quantity: 1 });
    expect(trialRequest({ madeFor: "team" })).toMatchObject({
      plan: "team",
      lookupKey: "team_monthly",
      quantity: TEAM_TRIAL_SEATS.start,
    });
  });

  it("starts a Team trial at 3 seats (call 33a)", () => {
    expect(TEAM_TRIAL_SEATS).toEqual({ start: 3, max: 10 });
    expect(trialRequest({ madeFor: "team" })?.quantity).toBe(3);
  });

  it("reads an empty body, today's first-sign-in call, as just me", () => {
    expect(trialRequest(undefined)).toMatchObject({ madeFor: "solo", plan: "pro" });
    expect(trialRequest(null)).toMatchObject({ madeFor: "solo", plan: "pro" });
    expect(trialRequest({})).toMatchObject({ madeFor: "solo", plan: "pro" });
  });

  it("refuses an answer it doesn't know, and never takes a plan or seats from the caller", () => {
    expect(trialRequest({ madeFor: "company" })).toBeNull();
    expect(trialRequest({ madeFor: 3 })).toBeNull();
    expect(trialRequest("team")).toBeNull();
    expect(trialRequest({ madeFor: "solo", plan: "team", seats: 50 })).toMatchObject({ plan: "pro", quantity: 1 });
  });

  it("covers every answer", () => {
    for (const madeFor of MADE_FOR_ANSWERS) expect(trialRequest({ madeFor })?.madeFor).toBe(madeFor);
  });
});

describe("trial metadata and idempotency", () => {
  it("marks the subscription as the automatic trial the seat cap keys on", () => {
    const req = trialRequest({ madeFor: "team" });
    if (!req) throw new Error("expected a request");
    expect(trialMetadata("u1", req)).toEqual({ supabase_user_id: "u1", source: "auto_trial", made_for: "team" });
  });

  it("keys every call of one person alike, so two answers in flight start one trial", () => {
    expect(trialIdempotencyKey("u1")).toBe("start-trial-u1");
    expect(trialIdempotencyKey("u1")).not.toBe(trialIdempotencyKey("u2"));
  });

  it("recognises Stripe's idempotency refusals and nothing else", () => {
    expect(isIdempotencyConflict({ type: "StripeIdempotencyError" })).toBe(true);
    expect(isIdempotencyConflict({ rawType: "idempotency_error" })).toBe(true);
    expect(isIdempotencyConflict({ code: "idempotency_key_in_use" })).toBe(true);
    expect(isIdempotencyConflict({ type: "StripeCardError" })).toBe(false);
    expect(isIdempotencyConflict(new Error("boom"))).toBe(false);
    expect(isIdempotencyConflict(null)).toBe(false);
  });
});

describe("stateFromProfile (no workspace yet, or a founder)", () => {
  it("reads each billing state", () => {
    expect(stateFromProfile({ plan_tier: "founder", subscription_status: "active" }).state).toBe("founder");
    expect(stateFromProfile({ plan_tier: "free", subscription_status: "inactive" })).toEqual({
      state: "trial_available",
      plan: "free",
      trial_ends_at: null,
    });
    expect(stateFromProfile(null).state).toBe("trial_available");
    expect(stateFromProfile({ plan_tier: "free", subscription_status: "canceled" }).state).toBe("trial_used");
    expect(
      stateFromProfile({ plan_tier: "team", subscription_status: "trialing", current_period_end: "2026-12-15T00:00:00Z" }),
    ).toEqual({ state: "trialing", plan: "team", trial_ends_at: "2026-12-15T00:00:00Z" });
    expect(stateFromProfile({ plan_tier: "duo", subscription_status: "past_due" }).state).toBe("paying");
  });
});

describe("stateFromSubscriptions (one trial per person, ever)", () => {
  it("a lapsed trial reads as used: onboarding says You're on Free", () => {
    expect(stateFromSubscriptions([{ status: "canceled", tier: "team", trial_end: 1 }])).toEqual({
      state: "trial_used",
      plan: "free",
      trial_ends_at: null,
    });
  });

  it("a trial already running keeps its plan and end", () => {
    expect(
      stateFromSubscriptions([
        { status: "canceled", tier: "pro", trial_end: null },
        { status: "trialing", tier: "duo", trial_end: 1_765_000_000 },
      ]),
    ).toEqual({ state: "trialing", plan: "duo", trial_ends_at: new Date(1_765_000_000_000).toISOString() });
  });

  it("a paid plan reads as paying", () => {
    expect(stateFromSubscriptions([{ status: "active", tier: "team", trial_end: null }])).toMatchObject({
      state: "paying",
      plan: "team",
    });
  });
});

describe("answerBeforeStripe (who starts nothing)", () => {
  const fresh = { plan_tier: "free", subscription_status: "inactive", current_period_end: null };

  it("a joiner with no workspace of their own starts nothing (call 26a)", () => {
    expect(answerBeforeStripe(fresh, false)).toEqual({
      started: false,
      reason: "no_workspace",
      state: "trial_available",
      plan: "free",
      trial_ends_at: null,
    });
  });

  it("a founder starts nothing, with or without a workspace", () => {
    const founder = { plan_tier: "founder", subscription_status: "active", current_period_end: null };
    expect(answerBeforeStripe(founder, true)).toMatchObject({ started: false, reason: "founder", state: "founder" });
    expect(answerBeforeStripe(founder, false)).toMatchObject({ reason: "founder" });
  });

  it("a person who owns a workspace goes on to Stripe", () => {
    expect(answerBeforeStripe(fresh, true)).toBeNull();
    expect(answerBeforeStripe(null, true)).toBeNull();
  });
});

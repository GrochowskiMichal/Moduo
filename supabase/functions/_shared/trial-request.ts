/**
 * The pure half of start-trial (AO-S1, specs/auth-onboarding.md; REPLAN calls
 * 25a, 26a, 33a), kept free of esm.sh imports so the backend tests can load it.
 *
 * - Who it's for picks the plan: solo → Pro, duo → Duo, team → Team (3 seats;
 *   the database lets a Team trial grow to 10, `workspace_seat_cap`). An empty
 *   body is the app's first-sign-in call: it reads as solo.
 * - A person who owns no live workspace starts nothing (a joiner, 26a).
 * - One trial per person, ever: any earlier subscription means none starts.
 * - The answer carries the plan state onboarding's last line needs, because
 *   the Stripe mirror (and so `billing_plan_state`) lags by a few seconds.
 */

import { type StartTrialAnswer, startTrialBodySchema } from "./contracts/http-bodies.ts";
import {
  type MadeFor,
  TEAM_TRIAL_SEATS,
  TRIAL_PLAN_FOR,
} from "./contracts/vocabularies.ts";

export type TrialPlan = (typeof TRIAL_PLAN_FOR)[MadeFor];

export interface TrialRequest {
  madeFor: MadeFor;
  plan: TrialPlan;
  /** The Stripe price's lookup key: trials bill monthly once a card is added. */
  lookupKey: `${TrialPlan}_monthly`;
  quantity: number;
}

/** The request body, or null when it isn't one start-trial takes. */
export function trialRequest(body: unknown): TrialRequest | null {
  const parsed = startTrialBodySchema.safeParse(body ?? {});
  if (!parsed.success) return null;
  const madeFor = parsed.data.madeFor ?? "solo";
  const plan = TRIAL_PLAN_FOR[madeFor];
  return {
    madeFor,
    plan,
    lookupKey: `${plan}_monthly`,
    quantity: plan === "team" ? TEAM_TRIAL_SEATS.start : 1,
  };
}

/** Stripe metadata on the trial: `source` is what the seat cap keys a Team trial on. */
export function trialMetadata(userId: string, req: TrialRequest): Record<string, string> {
  return { supabase_user_id: userId, source: "auto_trial", made_for: req.madeFor };
}

/**
 * One key per person, whatever the answer: two calls in flight together (the
 * app's first-sign-in call and onboarding's) collapse into one subscription,
 * and the loser gets an idempotency error instead of a second trial.
 */
export function trialIdempotencyKey(userId: string): string {
  return `start-trial-${userId}`;
}

/** Stripe refused the create because the key was used (same person, another answer) or is in flight. */
export function isIdempotencyConflict(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { type?: unknown; rawType?: unknown; code?: unknown };
  return (
    e.type === "StripeIdempotencyError" ||
    e.rawType === "idempotency_error" ||
    e.code === "idempotency_key_in_use"
  );
}

export type TrialAnswer = StartTrialAnswer;

const LIVE = new Set(["active", "trialing", "past_due"]);

/** The state from the profile's billing columns (written by recompute_entitlement). */
export function stateFromProfile(profile: {
  plan_tier?: string | null;
  subscription_status?: string | null;
  current_period_end?: string | null;
} | null): Pick<TrialAnswer, "state" | "plan" | "trial_ends_at"> {
  const plan = profile?.plan_tier ?? "free";
  const status = profile?.subscription_status ?? "inactive";
  if (plan === "founder") return { state: "founder", plan, trial_ends_at: null };
  if (status === "trialing") {
    return { state: "trialing", plan, trial_ends_at: profile?.current_period_end ?? null };
  }
  if (status === "active" || status === "past_due") return { state: "paying", plan, trial_ends_at: null };
  if (status === "canceled") return { state: "trial_used", plan: "free", trial_ends_at: null };
  return { state: "trial_available", plan: "free", trial_ends_at: null };
}

/**
 * The answer before Stripe is asked, or null to go on: a founder starts
 * nothing, and neither does a person who owns no live workspace (a joiner,
 * call 26a: their trial starts with a workspace of their own).
 */
export function answerBeforeStripe(
  profile: Parameters<typeof stateFromProfile>[0],
  ownsWorkspace: boolean,
): TrialAnswer | null {
  if (profile?.plan_tier === "founder") return { started: false, reason: "founder", ...stateFromProfile(profile) };
  if (!ownsWorkspace) return { started: false, reason: "no_workspace", ...stateFromProfile(profile) };
  return null;
}

/** A subscription as start-trial reads it from Stripe's list. */
export interface ListedSubscription {
  status: string;
  /** The price's `metadata.plan_tier`. */
  tier: string | null;
  /** Unix seconds. */
  trial_end: number | null;
}

/** The state when the person already had a subscription: no trial starts. */
export function stateFromSubscriptions(
  subs: readonly ListedSubscription[],
): Pick<TrialAnswer, "state" | "plan" | "trial_ends_at"> {
  const live = subs.find((s) => LIVE.has(s.status));
  if (!live) return { state: "trial_used", plan: "free", trial_ends_at: null };
  const plan = live.tier ?? "free";
  if (live.status === "trialing") {
    return {
      state: "trialing",
      plan,
      trial_ends_at: live.trial_end ? new Date(live.trial_end * 1000).toISOString() : null,
    };
  }
  return { state: "paying", plan, trial_ends_at: null };
}

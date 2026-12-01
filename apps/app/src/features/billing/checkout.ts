/**
 * Client side of create-checkout-session. One function for the paywall, the upgrade modal
 * and anywhere else that starts or changes a plan. The server decides what actually happens
 * (switch a trial in place, open the portal, or open Checkout); this just carries it out.
 */

import {
  isPlanState,
  type MadeFor,
  type PlanState,
  type StartTrialSkipReason,
} from "@contracts/vocabularies";

import { SUPABASE_URL } from "../../lib/runtime.web.client";
import type { BillingInterval, PaidPlan } from "./plans";
import { openStripeUrl } from "./stripe-url";

export type CheckoutOutcome = "redirected" | "switched";

export async function startCheckout(args: {
  accessToken: string | null;
  plan: PaidPlan;
  interval?: BillingInterval;
  seats?: number;
  /** Ask for the 30-day trial (card required up front) instead of the 14-day no-card one. */
  withCard?: boolean;
}): Promise<CheckoutOutcome> {
  if (!args.accessToken) throw new Error("Sign in to choose a plan.");

  const res = await fetch(`${SUPABASE_URL}/functions/v1/create-checkout-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${args.accessToken}` },
    body: JSON.stringify({
      plan: args.plan,
      interval: args.interval ?? "monthly",
      seats: args.seats,
      withCard: args.withCard,
      // Desktop (tauri://) can't be a Stripe return target; the server falls back to its own origin.
      ...(typeof window !== "undefined" && window.location.protocol.startsWith("http")
        ? {
            successUrl: `${window.location.origin}/?upgrade=success`,
            cancelUrl: `${window.location.origin}/?upgrade=cancelled`,
          }
        : {}),
    }),
  });
  const payload = (await res.json().catch(() => null)) as {
    url?: string;
    switched?: boolean;
    error?: string;
  } | null;
  if (!res.ok || payload?.error) throw new Error(payload?.error ?? "Couldn't start checkout.");
  if (payload?.switched) return "switched";
  if (!payload?.url) throw new Error("Checkout didn't return a link. Please try again.");
  await openStripeUrl(payload.url);
  return "redirected";
}

/** Extends a card-holding trial to 30 days. Safe to call any time; the server validates. */
export async function extendTrialIfEligible(accessToken: string | null): Promise<void> {
  if (!accessToken) return;
  try {
    await fetch(`${SUPABASE_URL}/functions/v1/extend-trial`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch (err) {
    console.warn("[billing] extend-trial failed (non-fatal):", err);
  }
}

export interface TrialAnswer {
  started: boolean;
  state: PlanState;
  /** A plan tier: the trial's on a start, otherwise the person's plan now. */
  plan: string;
  trial_ends_at: string | null;
  reason?: StartTrialSkipReason;
}

/**
 * Starts the no-card 14-day trial on the plan who it's for picks (AO-S1):
 * solo → Pro, duo → Duo, team → Team. Call it after the person's own
 * workspace exists: a person who owns none (a joiner) starts nothing. The
 * answer carries the state for onboarding's last line. Null when the call
 * failed (non-fatal: the server is idempotent, so asking again is safe).
 */
export async function startTrial(
  accessToken: string | null,
  madeFor?: MadeFor,
): Promise<TrialAnswer | null> {
  if (!accessToken) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/start-trial`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(madeFor ? { madeFor } : {}),
    });
    const payload = (await res.json().catch(() => null)) as TrialAnswer | null;
    if (
      !res.ok ||
      !payload ||
      typeof payload.started !== "boolean" ||
      !isPlanState(payload.state)
    ) {
      return null;
    }
    return payload;
  } catch (err) {
    console.warn("[billing] start-trial failed (non-fatal):", err);
    return null;
  }
}

/**
 * First sign-in asks for the trial; founders, people who had a plan, and
 * people without a workspace of their own are skipped by the server. Resolves
 * true once the answer is final, so the caller stops asking: a person with no
 * workspace yet (a joiner, call 26a) is asked again on a later load, after
 * they may have made their own.
 */
export async function ensureTrial(accessToken: string | null): Promise<boolean> {
  const answer = await startTrial(accessToken);
  return answer !== null && answer.reason !== "no_workspace";
}

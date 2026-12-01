/**
 * Edge Function: start-trial
 *
 * Starts the no-card 14-day trial for the authenticated user, on the plan their
 * onboarding answer picks (AO-S1, REPLAN calls 25a, 26a, 33a):
 *   body { madeFor: "solo" | "duo" | "team" } → Pro / Duo / Team (Team at 3 seats;
 *   the database lets a Team trial grow to 10). An empty body reads as solo.
 *
 * Nothing starts for a founder, for a person who owns no live workspace yet (a
 * joiner: their trial starts when they create their own), or for anyone who
 * ever had a subscription (one trial per person). Entitlements are resolved by
 * the Stripe Sync Engine + DB trigger, not written here.
 *
 * POST, Authorization: Bearer <access_token>.
 * Returns { started, state, plan, trial_ends_at, reason?, subscriptionId? }; state is
 * one of PLAN_STATES and reason one of START_TRIAL_SKIP_REASONS (@contracts).
 * Deploy with verify_jwt = false — the JWT is verified in code.
 */

import type Stripe from "https://esm.sh/stripe@14?target=deno";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import {
  authenticate,
  BILLING_CORS,
  formatStripeErr,
  getOrCreateCustomer,
  json,
  makeStripe,
  priceForLookupKey,
  stripeSecretKeyConfigError,
  TRIAL_DAYS_NO_CARD,
} from "../_shared/billing.ts";
import { APP_TOKEN_REFUSAL } from "../_shared/app-token.ts";
import { withAppCors } from "../_shared/cors.ts";
import { getDefaultSecretKey } from "../_shared/secret-keys.ts";
import {
  isIdempotencyConflict,
  type ListedSubscription,
  stateFromProfile,
  stateFromSubscriptions,
  type TrialAnswer,
  trialIdempotencyKey,
  trialMetadata,
  trialRequest,
  type TrialRequest,
} from "../_shared/trial-request.ts";

const stripe = makeStripe();

type Profile = { plan_tier: string | null; subscription_status: string | null; current_period_end: string | null };

/** The body as JSON, null when empty, or undefined when it isn't JSON. */
function parseBody(raw: string): unknown {
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** 26a: the trial starts with the person's own workspace, never on joining someone else's. */
async function ownsWorkspace(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("workspaces")
    .select("id")
    .eq("owner_id", userId)
    .is("deleted_at", null)
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

async function listSubscriptions(customerId: string): Promise<ListedSubscription[]> {
  const { data } = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 10 });
  return data.map((s: Stripe.Subscription) => ({
    status: s.status,
    tier: s.items.data[0]?.price?.metadata?.plan_tier ?? null,
    trial_end: s.trial_end ?? null,
  }));
}

function alreadyHad(subs: ListedSubscription[]): Response {
  return json({ started: false, reason: "already_had_subscription", ...stateFromSubscriptions(subs) } satisfies TrialAnswer);
}

/** Creates the trial; an idempotency refusal means another call for this person got there first. */
async function createTrial(customerId: string, userId: string, trial: TrialRequest): Promise<Response> {
  const price = await priceForLookupKey(stripe, trial.lookupKey);
  try {
    const sub = await stripe.subscriptions.create(
      {
        customer: customerId,
        items: [{ price: price.id, quantity: trial.quantity }],
        trial_period_days: TRIAL_DAYS_NO_CARD,
        trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
        metadata: trialMetadata(userId, trial),
      },
      { idempotencyKey: trialIdempotencyKey(userId) },
    );
    return json({
      started: true,
      state: "trialing",
      plan: trial.plan,
      subscriptionId: sub.id,
      trial_ends_at: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
    } satisfies TrialAnswer);
  } catch (err) {
    if (!isIdempotencyConflict(err)) throw err;
    const now = await listSubscriptions(customerId);
    if (now.length === 0) return json({ error: "A trial is starting. Try again in a moment." }, { status: 409 });
    return alreadyHad(now);
  }
}

Deno.serve(withAppCors(BILLING_CORS, async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  try {
    const keyErr = stripeSecretKeyConfigError();
    if (keyErr) return json({ error: keyErr }, { status: 500 });

    const body = parseBody(await req.text());
    if (body === undefined) return json({ error: "Invalid JSON body" }, { status: 400 });
    const trial = trialRequest(body);
    if (!trial) return json({ error: "madeFor must be solo, duo or team" }, { status: 400 });

    const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", getDefaultSecretKey(), {
      auth: { persistSession: false },
    });
    const caller = await authenticate(supabase, req.headers.get("Authorization"));
    if (caller.kind === "app") return json(APP_TOKEN_REFUSAL, { status: 403 });
    if (caller.kind !== "person") return json({ error: "Unauthorized" }, { status: 401 });
    const user = caller.user;

    const { data: me } = await supabase
      .from("profiles")
      .select("plan_tier, subscription_status, current_period_end")
      .eq("id", user.id)
      .single<Profile>();
    if (me?.plan_tier === "founder") {
      return json({ started: false, reason: "founder", ...stateFromProfile(me) } satisfies TrialAnswer);
    }
    if (!(await ownsWorkspace(supabase, user.id))) {
      return json({ started: false, reason: "no_workspace", ...stateFromProfile(me) } satisfies TrialAnswer);
    }

    const customerId = await getOrCreateCustomer(stripe, supabase, user);
    const existing = await listSubscriptions(customerId);
    if (existing.length > 0) return alreadyHad(existing);
    return await createTrial(customerId, user.id, trial);
  } catch (err) {
    console.error("[start-trial]", err);
    return json({ error: formatStripeErr(err) }, { status: 500 });
  }
}));

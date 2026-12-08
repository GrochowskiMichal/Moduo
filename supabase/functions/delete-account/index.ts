/**
 * Edge Function: delete-account (DF-19h)
 *
 * Permanently deletes the caller's account. A client can't delete its own auth
 * user or cascade safely, so this runs with the project's default secret key
 * (service-role credentials) and the Stripe secret key.
 *
 * Deploy with verify_jwt = false — the caller's JWT is verified in code (getUser).
 *
 * Guard (ratified): if the caller SOLELY owns a workspace that still has other
 * members, deletion is BLOCKED (would orphan teammates) — the response lists the
 * blocking workspaces so the UI can tell the user to hand off ownership or delete
 * them first. An owned *solo* workspace (no other members) is safe: it is
 * cascade-deleted with the account (FKs: auth.users → profiles → workspaces(owner)
 * → workspace_members, all ON DELETE CASCADE; the caller's own memberships in
 * other workspaces cascade via workspace_members.user_id → profiles).
 *
 * Erasure (2026-10-07): the cascade doesn't reach Stripe, Storage, booking links,
 * integration tokens or the waitlist. ../_shared/account-erasure.ts removes those
 * first and deletes the auth user last, so a failed run can simply be retried.
 * PRIV-2b adds two SQL steps (service role only): our stripe.* copy of the customer
 * (account_scrub_stripe_mirror) and what the user leaves in other people's
 * workspaces (account_erase_workspace_data).
 * PRIV-3 adds the app's usage analytics at PostHog, first of all; without the
 * POSTHOG_PERSONAL_API_KEY / POSTHOG_PROJECT_ID secrets that step only logs a warning.
 * TX-8 erases the address's email records (outbox, do-not-email list, build-updates
 * subscription) before the auth delete, and after it sends the "account deleted"
 * email (A2) straight through Resend (RESEND_API_KEY, already set). A failed send
 * is only a warning: the account is gone by then.
 *
 * Returns:
 *   200 { ok: true }
 *   409 { blocked: true, workspaces: [{ id, name }] }
 *   401 { error }  /  500 { error, step? }
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import {
  deleteAccount,
  type ErasureDb,
  ErasureError,
  erasureErrorMessage,
} from "../_shared/account-erasure.ts";
import { APP_TOKEN_REFUSAL, verifiedPerson } from "../_shared/app-token.ts";
import { makeStripe, stripeSecretKeyConfigError } from "../_shared/billing.ts";
import { accountDeletedFarewell } from "../_shared/email/account-deleted-send.ts";
import { postHogEraserFromEnv } from "../_shared/posthog-erasure.ts";
import { withAppCors } from "../_shared/cors.ts";
import { getDefaultSecretKey } from "../_shared/secret-keys.ts";
import { waitlistBumpEmailHash } from "../_shared/waitlist-bump.ts";

const CORS = { methods: "POST, OPTIONS", headers: "authorization, content-type" };

const json = (body: unknown, init?: ResponseInit) => Response.json(body, init);

Deno.serve(withAppCors(CORS, async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, { status: 405 });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      getDefaultSecretKey(),
      { auth: { persistSession: false } },
    );

    const caller = await verifiedPerson(supabase.auth, req.headers.get("Authorization"));
    if (caller.kind === "app") return json(APP_TOKEN_REFUSAL, { status: 403 });
    if (caller.kind !== "person") return json({ error: "Unauthorized" }, { status: 401 });
    const user = caller.user;

    // supabase-js parses select() column strings at the type level, which can't be
    // checked against ErasureDb (TS2589), so only `from` is cast; storage and auth check.
    const db: ErasureDb = {
      from: (table) => supabase.from(table) as unknown as ReturnType<ErasureDb["from"]>,
      rpc: (fn, args) => supabase.rpc(fn, args),
      storage: supabase.storage,
      auth: supabase.auth,
    };
    // null when the key is missing: the erasure then refuses to finish for anyone
    // who has a Stripe customer, instead of leaving that record behind.
    const stripe = stripeSecretKeyConfigError() ? null : makeStripe();

    const posthog = postHogEraserFromEnv((name) => Deno.env.get(name));

    // getDefaultSecretKey throws when the key is missing, so this is never null here.
    const secretKey = getDefaultSecretKey();
    const waitlistEmailHash = (email: string) => waitlistBumpEmailHash(secretKey, email);

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const farewell = resendKey ? accountDeletedFarewell({ apiKey: resendKey, timeoutMs: 5_000 }) : null;

    const result = await deleteAccount(
      { db, stripe, posthog, waitlistEmailHash, farewell },
      // An unconfirmed address may be someone else's: it must not delete their waitlist rows.
      { id: user.id, email: user.email_confirmed_at ? (user.email ?? null) : null },
    );
    if (result.status === "blocked") {
      return json({ blocked: true, workspaces: result.workspaces }, { status: 409 });
    }
    if (result.warnings.length > 0) {
      console.warn("[delete-account] deleted with warnings", user.id, result.warnings);
    }
    return json({ ok: true });
  } catch (err) {
    console.error("[delete-account]", err);
    if (err instanceof ErasureError) {
      return json({ error: erasureErrorMessage(err.step), step: err.step }, { status: 500 });
    }
    return json({ error: err instanceof Error ? err.message : "Internal error" }, { status: 500 });
  }
}));

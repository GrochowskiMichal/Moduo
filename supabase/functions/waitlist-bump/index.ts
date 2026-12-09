/**
 * Edge Function: waitlist-bump (AO-S3, specs/auth-onboarding.md call 35a)
 *
 * Tobi's "Good boy" on S6b: moves a waitlisted address up 10 places, once, and
 * answers whether this was the first time. The logic and the contract are in
 * ./handler.ts; the SQL is public.waitlist_bump().
 *
 * Deploy with verify_jwt = false (config.toml): the person isn't signed in.
 * Secrets: SUPABASE_URL and SUPABASE_SECRET_KEYS (both provided by the platform).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import { getDefaultSecretKey } from "../_shared/secret-keys.ts";
import { handleWaitlistBump } from "./handler.ts";

const SECRET_KEY = getDefaultSecretKey();

const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", SECRET_KEY, {
  auth: { persistSession: false },
});

Deno.serve((req: Request) =>
  handleWaitlistBump(req, {
    secret: SECRET_KEY,
    rpc: async (args) => {
      const { data, error } = await supabase.rpc("waitlist_bump", args);
      return { data, error: error ? { code: error.code, message: error.message } : null };
    },
  }),
);

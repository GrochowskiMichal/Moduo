import { createClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import { caldavCheck } from "../_shared/caldav.ts";
import { icsCheck } from "../_shared/ics-feed.ts";
import { safeErrorCode } from "../_shared/safe-fetch.ts";
import { withAppCors } from "../_shared/cors.ts";
import { getDefaultSecretKey } from "../_shared/secret-keys.ts";
import { type CaldavWebDeps, handleCaldavWeb, type LiveAccountRow } from "./handler.ts";

// Deployed with verify_jwt=false; the handler verifies the person's JWT itself.
// See handler.ts. Never log the request: it carries a password.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ENC = Deno.env.get("MODUO_TOKEN_ENCRYPTION_SECRET") ?? "";
const CORS = { methods: "POST, OPTIONS", headers: "authorization, x-client-info, apikey, content-type" };

const db = createClient(SUPABASE_URL, getDefaultSecretKey(), { auth: { persistSession: false } });

const deps: CaldavWebDeps = {
  auth: db.auth,
  encryptionSecret: ENC,
  async accounts(userId) {
    const res = await db
      .from("calendar_accounts")
      .select("id, provider, external_id, sync_token")
      .eq("owner_id", userId)
      .in("provider", ["caldav", "ics"])
      .is("deleted_at", null);
    if (res.error) throw new Error(`calendar accounts: ${res.error.message}`);
    return (res.data ?? []) as LiveAccountRow[];
  },
  async storedKeys(userId, provider) {
    const res = await db
      .from("user_integrations")
      .select("account_key")
      .eq("user_id", userId)
      .eq("provider", provider);
    if (res.error) throw new Error(`stored keys: ${res.error.message}`);
    return ((res.data ?? []) as { account_key: string }[]).map((r) => r.account_key);
  },
  save: async (row) => {
    const res = await db.from("user_integrations").upsert(row, { onConflict: "user_id,provider,account_key" });
    return { error: res.error };
  },
  remove: async (userId, provider, key) => {
    const res = await db
      .from("user_integrations")
      .delete()
      .eq("user_id", userId)
      .eq("provider", provider)
      .eq("account_key", key);
    return { error: res.error };
  },
  check: (desc, password) => caldavCheck(desc, password, { signal: AbortSignal.timeout(10_000) }),
  checkIcs: (url) => icsCheck(url, { signal: AbortSignal.timeout(15_000) }),
};

Deno.serve(
  withAppCors(CORS, async (req: Request) => {
    try {
      return await handleCaldavWeb(req, deps);
    } catch (err) {
      console.error("[calendar-live-web] failed:", safeErrorCode(err, "internal"));
      return new Response(JSON.stringify({ error: "internal" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }
  }),
);

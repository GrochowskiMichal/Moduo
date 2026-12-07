/**
 * Edge Function: workspace-invite-preview (AO-S2, specs/auth-onboarding.md)
 *
 * Names an invite before it's accepted, signed in or not: the join page's
 * context card ("Northwind Studio / Invited by Jamie Ross") and frames I1–I6.
 * The answer comes from public.workspace_invite_preview
 * (20261201120200_workspace_invite_preview.sql), which only the server may
 * call: signed-out pages reach the database through Edge Functions, never a
 * definer function anon can run.
 *
 * Method: POST, body { token }. The token stays out of the URL and the logs.
 * Auth:   optional. supabase.functions.invoke sends the person's session when
 *         there is one, else the publishable key. A verified session makes
 *         the read check the invite's address (other_address); anything else
 *         reads as signed out. An app's OAuth token is refused (403).
 * Returns: 200 { state, … } as the SQL function answers it (rate_limited
 *         included) · 400 invalid_body · 403 app_token · 413 too_large ·
 *         500 server_error.
 *
 * Guessing: the caller key is an HMAC of the client IP (_shared/client-ip.ts),
 * never stored raw; the SQL function counts unknown tokens per key.
 * Deploy with verify_jwt = false (config.toml): signed-out callers have no JWT.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import { APP_TOKEN_REFUSAL, verifiedPerson } from "../_shared/app-token.ts";
import { clientIp } from "../_shared/client-ip.ts";
import { parseJsonBody, workspaceInvitePreviewBodySchema } from "../_shared/contracts/http-bodies.ts";
import { withAppCors } from "../_shared/cors.ts";
import { getDefaultSecretKey } from "../_shared/secret-keys.ts";

const SECRET_KEY = getDefaultSecretKey();
const MAX_BODY_BYTES = 1024;

const hmacKey = crypto.subtle.importKey(
  "raw",
  new TextEncoder().encode(SECRET_KEY),
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign"],
);

async function hashIp(ip: string): Promise<string> {
  const sig = await crypto.subtle.sign(
    "HMAC",
    await hmacKey,
    new TextEncoder().encode(`invite-preview:v1:${ip}`),
  );
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

Deno.serve(
  withAppCors(
    { methods: "POST, OPTIONS", headers: "apikey, authorization, content-type, x-client-info" },
    async (req: Request) => {
      if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

      if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
        return json({ error: "too_large" }, 413);
      }
      const raw = await req.text();
      if (raw.length > MAX_BODY_BYTES) return json({ error: "too_large" }, 413);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ error: "invalid_body" }, 400);
      }
      const parsed = parseJsonBody(workspaceInvitePreviewBodySchema, body);
      if (!parsed.success) return json({ error: "invalid_body" }, 400);

      const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", SECRET_KEY, {
        auth: { persistSession: false },
      });
      const caller = await verifiedPerson(supabase.auth, req.headers.get("Authorization"));
      if (caller.kind === "app") return json(APP_TOKEN_REFUSAL, 403);

      const { data, error } = await supabase.rpc("workspace_invite_preview", {
        p_token: parsed.data.token,
        p_user_id: caller.kind === "person" ? caller.user.id : null,
        p_ip_hash: await hashIp(clientIp(req)),
      });
      if (error) {
        console.error("[workspace-invite-preview] rpc error:", error.code, error.message);
        return json({ error: "server_error" }, 500);
      }
      return json(data);
    },
  ),
);

/**
 * Tobi's "Good boy" (AO-S3, specs/auth-onboarding.md call 35a; frames S6b–S6d).
 * index.ts wires it to Deno.serve; the logic is here so rstest can run it.
 *
 * Method: POST
 * Auth:   none (the person is on the waitlist, not signed in; deploy with --no-verify-jwt)
 * Body:   { email: string }   the address the person joined with on S5
 * Returns: 200 { success: true, first: boolean }
 *            first: true  → S6c "Tobi moved you up 10 places on the waitlist."
 *            first: false → S6d "Tobi already moved you up. He's still a good boy."
 *          The answer only says whether Tobi was asked about this address
 *          before. An address that never joined answers true, then false,
 *          exactly like one that did, and nothing is added to the waitlist.
 *          400 invalid_email · 403 origin · 405 · 413 too large · 429 rate_limited · 500
 *
 * The move itself is public.waitlist_bump() (20261208120200_waitlist_bump.sql):
 * a pending row moves up 10 places once. Abuse controls match waitlist-join's:
 * the shared origin allowlist (_shared/waitlist-origin.ts), a body cap, and a
 * per-IP (20/hour) + global (500/10 min) limit counted atomically in SQL. The
 * address and the IP reach the ledgers only as keyed hashes (_shared/waitlist-bump.ts).
 */

import { clientIp } from "../_shared/client-ip.ts";
import { parseJsonBody, waitlistBumpBodySchema } from "../_shared/contracts/http-bodies.ts";
import { waitlistBumpEmailHash, waitlistBumpIpHash } from "../_shared/waitlist-bump.ts";
import { isWaitlistOrigin } from "../_shared/waitlist-origin.ts";

export const MAX_BODY_BYTES = 512;

export type WaitlistBumpRpcArgs = { p_email: string; p_email_hash: string; p_ip_hash: string };
export type WaitlistBumpRpcResult = { data: unknown; error: { code?: string; message: string } | null };

export type WaitlistBumpDeps = {
  /** The project's secret key: the HMAC key for both hashes. */
  secret: string;
  /** supabase.rpc("waitlist_bump", args) with the service role. */
  rpc: (args: WaitlistBumpRpcArgs) => Promise<WaitlistBumpRpcResult>;
};

function corsHeaders(origin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body: unknown, status: number, headers: HeadersInit): Response {
  return Response.json(body, {
    status,
    headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function handleWaitlistBump(req: Request, deps: WaitlistBumpDeps): Promise<Response> {
  const origin = req.headers.get("origin");
  if (!isWaitlistOrigin(origin)) {
    return new Response("Forbidden", { status: 403, headers: { Vary: "Origin" } });
  }
  const cors = corsHeaders(origin);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405, cors);
  }

  // Refuse a declared oversize body before reading it; the check after the read
  // still catches a chunked one.
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return json({ error: "too_large" }, 413, cors);
  }

  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return json({ error: "too_large" }, 413, cors);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "invalid_email" }, 400, cors);
    }
    const parsed = parseJsonBody(waitlistBumpBodySchema, body);
    if (!parsed.success) {
      return json({ error: "invalid_email" }, 400, cors);
    }
    const { email } = parsed.data;

    const { data, error } = await deps.rpc({
      p_email: email,
      p_email_hash: await waitlistBumpEmailHash(deps.secret, email),
      p_ip_hash: await waitlistBumpIpHash(deps.secret, clientIp(req)),
    });

    if (error) {
      if (error.code === "22023") {
        return json({ error: "invalid_email" }, 400, cors);
      }
      console.error("[waitlist-bump] rpc error:", error.code, error.message);
      return json({ error: "server_error" }, 500, cors);
    }
    if (data === "rate_limited") {
      return json({ error: "rate_limited" }, 429, { ...cors, "Retry-After": "3600" });
    }
    if (data !== "first" && data !== "already") {
      console.error("[waitlist-bump] unexpected answer:", data);
      return json({ error: "server_error" }, 500, cors);
    }

    // Never log the address: the answer alone is enough to follow the traffic.
    console.log(`[waitlist-bump] ok (${data})`);
    return json({ success: true, first: data === "first" }, 200, cors);
  } catch (err) {
    console.error("[waitlist-bump] unexpected error:", err);
    return json({ error: "server_error" }, 500, cors);
  }
}

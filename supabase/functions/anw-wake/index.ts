/**
 * Edge Function: anw-wake (specs/anw-v1.md ANW-18, decision 26).
 *
 * Two callers:
 *  - the pg_cron job `anw-cloud-wake` (anw_cloud__tick), with
 *    `x-anw-wake-secret` from Vault: runs the cloud fallback (./handler.ts);
 *  - Settings, with the person's JWT and `{ di_id, url, token }` or
 *    `{ di_id, remove: true }`: encrypts and saves the routine trigger. The
 *    token never comes back.
 *
 * Deploy with verify_jwt = false (the cron caller has no JWT; the save path
 * verifies the JWT itself). Secrets: MODUO_TOKEN_ENCRYPTION_SECRET (shared with
 * manage-integration), SUPABASE_URL and SUPABASE_SECRET_KEYS (platform).
 * Deploying asks first (rule 11).
 *
 * The routine trigger API is a research preview: any non-2xx is "unavailable".
 */

import { createClient } from "jsr:@supabase/supabase-js@2";

import { withAppCors } from "../_shared/cors.ts";
import { getDefaultSecretKey } from "../_shared/secret-keys.ts";
import { type ServiceRpcConfig, serviceRpc } from "../_shared/service-rpc.ts";
import { decryptToken, encryptToken } from "../_shared/token-cipher.ts";
import {
  type CloudCandidate,
  handleSave,
  handleWakeRequest,
} from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ENC = Deno.env.get("MODUO_TOKEN_ENCRYPTION_SECRET") ?? "";
const FIRE_TIMEOUT_MS = 15_000;

const supabase = createClient(SUPABASE_URL, getDefaultSecretKey(), {
  auth: { persistSession: false },
});

function rpcConfig(): ServiceRpcConfig {
  if (!SUPABASE_URL) throw new Error("SUPABASE_URL is not set");
  return { baseUrl: SUPABASE_URL, key: getDefaultSecretKey() };
}

function report(event: string, detail: Record<string, unknown>) {
  console.log(`[anw-wake] ${event}`, JSON.stringify(detail));
}

async function fire(url: string, token: string, text: string): Promise<number> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "experimental-cc-routine-2026-04-01",
    },
    body: JSON.stringify({ text }),
    redirect: "manual",
    signal: AbortSignal.timeout(FIRE_TIMEOUT_MS),
  });
  await res.body?.cancel();
  return res.status;
}

Deno.serve(
  withAppCors(
    {
      methods: "POST, OPTIONS",
      headers: "authorization, content-type, apikey, x-client-info",
    },
    async (req) => {
      const config = rpcConfig();
      const cronSecret = req.headers.get("x-anw-wake-secret");
      if (cronSecret !== null || req.method !== "POST") {
        const result = await handleWakeRequest(
          { method: req.method, secret: cronSecret },
          {
            authorize: (secret) =>
              serviceRpc<boolean>(config, "anw_cloud__authorize", {
                p_secret: secret,
              }),
            now: () => Date.now(),
            pending: () =>
              serviceRpc<CloudCandidate[]>(config, "anw_cloud__pending", {}),
            decrypt: (cipher, userId) => decryptToken(cipher, ENC, userId),
            claim: (diId, ids) =>
              serviceRpc<boolean>(config, "anw_cloud__claim", {
                p_di_id: diId,
                p_wake_ids: ids,
              }),
            release: async (diId, ids) => {
              await serviceRpc<null>(config, "anw_cloud__release", {
                p_di_id: diId,
                p_wake_ids: ids,
              });
            },
            noteOffline: async (ids, text) => {
              await serviceRpc<null>(config, "anw_cloud__note_offline", {
                p_wake_ids: ids,
                p_text: text,
              });
            },
            fire,
            report,
          },
        );
        return Response.json(result.body, { status: result.status });
      }
      if (!ENC)
        return Response.json({ error: "not_configured" }, { status: 503 });
      const input = await req.json().catch(() => ({}));
      const result = await handleSave(input, {
        auth: supabase.auth,
      authorization: req.headers.get("Authorization"),
        encrypt: (plain, userId) => encryptToken(plain, ENC, userId),
        save: (userId, diId, url, cipher) =>
          serviceRpc<boolean>(config, "anw_cloud__save", {
            p_user: userId,
            p_di_id: diId,
            p_url: url,
            p_cipher: cipher,
          }),
      });
      return Response.json(result.body, { status: result.status });
    },
  ),
);

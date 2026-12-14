/**
 * Edge Function: chat-link-preview (CF-7, chat final pass call 13)
 *
 * Previews of outside links in chat: reads a posted link's page on the server
 * (never in the browser), with _shared/safe-fetch.ts's guard on every hop,
 * size caps and timeouts; caches the result for every workspace; stores the
 * image in the private `chat-link-previews` bucket and answers with signed
 * URLs. How a request is handled: ./handler.ts. What is read: ./preview.ts.
 *
 * Deploy with verify_jwt = false: the caller's JWT is verified here
 * (`verifiedPerson`); an app's OAuth token gets APP_TOKEN_REFUSAL (handler.ts).
 *
 * Secrets: none of its own. SUPABASE_URL and SUPABASE_SECRET_KEYS are the
 * platform's. An image goes back as a signed Storage path
 * (/storage/v1/object/sign/chat-link-previews/<hash>?token=…), which the app
 * puts after its own Supabase URL.
 */

import { createClient } from "@supabase/supabase-js";

import { verifiedPerson } from "../_shared/app-token.ts";
import { parseSecretKeys } from "../_shared/secret-keys.ts";
import { type CacheRow, createPreviewHandler, type Deps } from "./handler.ts";
import { readPreview } from "./preview.ts";
import { guardedReader } from "./reader.ts";

const BUCKET = "chat-link-previews";
/** Signed image URLs last this long; the app reads previews again on its next visit. */
const SIGNED_URL_SECONDS = 6 * 3600;

type Env = (name: string) => string | undefined;

export function liveDeps(env: Env, fetchImpl: typeof fetch = fetch): Deps {
  const client = createClient(env("SUPABASE_URL") ?? "", parseSecretKeys(env("SUPABASE_SECRET_KEYS")), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchImpl },
  });
  const reader = guardedReader();
  return {
    async verify(header) {
      const caller = await verifiedPerson(client.auth, header);
      return caller.kind === "person" ? { kind: "person", userId: caller.user.id } : caller;
    },
    async targets(userId, ids) {
      const { data, error } = await client.rpc("chat_link_preview__targets", {
        p_user: userId,
        p_message_ids: ids,
      });
      if (error) throw new Error(error.message);
      type Row = { o_id: string; o_workspace_id: string; o_body: string; o_show: boolean };
      return ((data ?? []) as Row[]).map((r) => ({
        id: r.o_id,
        workspaceId: r.o_workspace_id,
        body: r.o_body ?? "",
        show: r.o_show === true,
      }));
    },
    async cacheGet(hashes) {
      const { data, error } = await client.from("chat_link_previews").select("*").in("url_hash", hashes);
      if (error) throw new Error(error.message);
      return (data ?? []) as CacheRow[];
    },
    async cachePut(row) {
      const { error } = await client.from("chat_link_previews").upsert(row, { onConflict: "url_hash" });
      if (error) throw new Error(error.message);
    },
    async rateCheck(userId, workspaceId) {
      const { data, error } = await client.rpc("chat_link_preview__rate_check", {
        p_user: userId,
        p_workspace: workspaceId,
      });
      if (error) throw new Error(error.message);
      return data === "ok" ? "ok" : data === "workspace_busy" ? "workspace_busy" : "rate_limited";
    },
    async storeImage(path, bytes, type) {
      const { error } = await client.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: true });
      if (error) console.warn("[chat-link-preview] image upload failed", error.message);
      return !error;
    },
    async signImages(paths) {
      const { data, error } = await client.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
      if (error) throw new Error(error.message);
      const out = new Map<string, string>();
      for (const row of data ?? []) {
        if (!row.path || !row.signedUrl || row.error) continue;
        // The path and token only: the app puts its own Supabase URL in front
        // (inside the local runtime SUPABASE_URL is the gateway's, not one a browser reaches).
        const signed = new URL(row.signedUrl);
        out.set(row.path, signed.pathname + signed.search);
      }
      return out;
    },
    readPreview: (url) => readPreview(url, reader),
    now: () => Date.now(),
    async prune() {
      const cutoff = new Date(Date.now() - 86_400_000).toISOString();
      const { data } = await client
        .from("chat_link_previews")
        .select("url_hash, image_path")
        .lt("expires_at", cutoff)
        .limit(50);
      const rows = (data ?? []) as Array<{ url_hash: string; image_path: string | null }>;
      if (rows.length === 0) return;
      // Rows first, still expired at delete time: a row read again meanwhile keeps its picture.
      const { data: gone } = await client
        .from("chat_link_previews")
        .delete()
        .in(
          "url_hash",
          rows.map((r) => r.url_hash),
        )
        .lt("expires_at", cutoff)
        .select("image_path");
      const images = ((gone ?? []) as Array<{ image_path: string | null }>)
        .map((r) => r.image_path)
        .filter((p): p is string => !!p);
      if (images.length > 0) await client.storage.from(BUCKET).remove(images);
    },
  };
}

// Under the Supabase runtime only; the tests import the handler.
type DenoServe = { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): unknown };
const deno = (globalThis as { Deno?: DenoServe }).Deno;
if (deno) deno.serve(createPreviewHandler(liveDeps((name) => deno.env.get(name))));

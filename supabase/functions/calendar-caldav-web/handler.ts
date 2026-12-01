/**
 * calendar-caldav-web (booking-live-availability): a host keeps a CalDAV
 * calendar live for their booking links by giving the server its password once.
 * Asked only when a link counts a CalDAV calendar (the booking link editor);
 * the desktop keychain keeps its own copy as before.
 *
 * Who: the person's Supabase session, verified with getUser(); only their own
 * live CalDAV calendar rows. An app token is refused (app-token.ts).
 *
 * POST { action: "store", accountId, password } → { ok }    checked against the
 *   server first (PROPFIND), then kept encrypted on user_integrations (provider
 *   caldav, account_key the server and username: one password serves every
 *   calendar of that server), the Microsoft refresh token's scheme
 *   (token-cipher.ts, MODUO_TOKEN_ENCRYPTION_SECRET with a per-user key)
 *   404 account_not_found · 400 bad_password · 409 caldav_auth_failed ·
 *   502 caldav_unreachable · 503 not_configured
 * POST { action: "status" } → { live: [accountId…] }   which of the caller's
 *   CalDAV calendars the server can read; never the password
 * POST { action: "forget", accountId } → { ok }        drops the stored password
 *   (removing the calendar does the same: calendar_accounts_forget_caldav)
 *
 * The password is never logged and never answered back. Pure (no esm.sh), so
 * Node tests can import it.
 */

import { APP_TOKEN_REFUSAL, type UserVerifier, verifiedPerson } from "../_shared/app-token.ts";
import { type CaldavDescriptor, caldavCredentialKey, readCaldavDescriptor } from "../_shared/caldav.ts";
import { encryptToken } from "../_shared/token-cipher.ts";

type DbError = { message: string } | null;

export type CaldavAccountRow = { id: string; provider: string; sync_token: string | null };

export type CaldavCredentialRow = {
  user_id: string;
  provider: "caldav";
  account_key: string;
  access_token_enc: string;
  refresh_token_enc: string;
  token_expiry?: null;
  updated_at?: string;
};

export interface CaldavWebDeps {
  auth: UserVerifier<{ id: string }>;
  encryptionSecret: string;
  /** The caller's live calendar accounts (owner = them, not removed). */
  accounts(userId: string): Promise<CaldavAccountRow[]>;
  /** The account_keys of the caller's stored CalDAV passwords. */
  storedKeys(userId: string): Promise<string[]>;
  save(row: CaldavCredentialRow): Promise<{ error: DbError }>;
  remove(userId: string, accountKey: string): Promise<{ error: DbError }>;
  /** Whether the server takes the password (caldav.ts caldavCheck). */
  check(desc: CaldavDescriptor, password: string): Promise<"ok" | "auth_failed" | "unreachable">;
  now?: () => Date;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The caller's live CalDAV calendar with this id, and its descriptor. */
async function ownCaldav(deps: CaldavWebDeps, uid: string, accountId: unknown) {
  if (typeof accountId !== "string" || !accountId) return null;
  const row = (await deps.accounts(uid)).find((a) => a.id === accountId && a.provider === "caldav");
  const desc = row ? readCaldavDescriptor(row.sync_token) : null;
  return row && desc ? { row, desc } : null;
}

async function store(deps: CaldavWebDeps, uid: string, body: Record<string, unknown>): Promise<Response> {
  if (!deps.encryptionSecret) return json({ error: "not_configured" }, 503);
  const found = await ownCaldav(deps, uid, body.accountId);
  if (!found) return json({ error: "account_not_found" }, 404);
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || password.length > 1024) return json({ error: "bad_password" }, 400);
  const verdict = await deps.check(found.desc, password);
  if (verdict === "auth_failed") return json({ error: "caldav_auth_failed" }, 409);
  if (verdict !== "ok") return json({ error: "caldav_unreachable" }, 502);
  const saved = await deps.save({
    user_id: uid,
    provider: "caldav",
    account_key: caldavCredentialKey(found.desc.serverUrl, found.desc.username),
    // NOT NULL on the table; a CalDAV credential has no access token.
    access_token_enc: "",
    refresh_token_enc: await encryptToken(password, deps.encryptionSecret, uid),
    token_expiry: null,
    updated_at: (deps.now?.() ?? new Date()).toISOString(),
  });
  if (saved.error) {
    console.error("[calendar-caldav-web] save failed:", saved.error.message);
    return json({ error: "save_failed" }, 500);
  }
  return json({ ok: true });
}

async function status(deps: CaldavWebDeps, uid: string): Promise<Response> {
  const keys = new Set(await deps.storedKeys(uid));
  const live: string[] = [];
  for (const row of await deps.accounts(uid)) {
    if (row.provider !== "caldav") continue;
    const desc = readCaldavDescriptor(row.sync_token);
    if (desc && keys.has(caldavCredentialKey(desc.serverUrl, desc.username))) live.push(row.id);
  }
  return json({ live });
}

async function forget(deps: CaldavWebDeps, uid: string, body: Record<string, unknown>): Promise<Response> {
  const found = await ownCaldav(deps, uid, body.accountId);
  if (!found) return json({ error: "account_not_found" }, 404);
  const removed = await deps.remove(uid, caldavCredentialKey(found.desc.serverUrl, found.desc.username));
  if (removed.error) return json({ error: "forget_failed" }, 500);
  return json({ ok: true });
}

export async function handleCaldavWeb(req: Request, deps: CaldavWebDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const caller = await verifiedPerson(deps.auth, req.headers.get("Authorization"));
  if (caller.kind === "app") return json(APP_TOKEN_REFUSAL, 403);
  if (caller.kind !== "person") return json({ error: "unauthorized" }, 401);
  const uid = caller.user.id;
  const body = await readBody(req);
  switch (body.action) {
    case "store":
      return store(deps, uid, body);
    case "status":
      return status(deps, uid);
    case "forget":
      return forget(deps, uid, body);
    default:
      return json({ error: "unknown_action" }, 400);
  }
}

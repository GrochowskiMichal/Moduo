/**
 * calendar-live-web (booking-live-availability): a host keeps a CalDAV calendar
 * or an ICS feed live for their booking links (and synced by the server) by
 * giving the server its password or address once. Asked only when a link counts
 * such a calendar (the booking link editor); the desktop keychain keeps its own
 * copy as before.
 *
 * Who: the person's Supabase session, verified with getUser(); only their own
 * live calendar rows. An app token is refused (app-token.ts).
 *
 * POST { action: "store", accountId, password } → { ok }    a CalDAV password,
 *   checked against the server first (PROPFIND), kept on user_integrations
 *   (provider caldav, account_key the server and username: one password serves
 *   every calendar of that server)
 *   404 account_not_found · 400 bad_password · 409 caldav_auth_failed · 502 caldav_unreachable
 * POST { action: "store_ics", accountId, url } → { ok }      an ICS feed's address,
 *   matched to the calendar it was added as (its feed id, ics-feed.ts icsFeedKey)
 *   and fetched once, kept on user_integrations (provider ics, account_key the feed id)
 *   404 account_not_found · 400 bad_url · 409 ics_url_mismatch · 502 ics_unreachable
 * POST { action: "status" } → { live: [accountId…] }   which of the caller's
 *   CalDAV and ICS calendars the server can read; never a credential
 * POST { action: "forget", accountId } → { ok }        drops the stored credential
 *   (removing the calendar does the same: calendar_accounts_forget_caldav)
 * Any store: 503 not_configured without MODUO_TOKEN_ENCRYPTION_SECRET.
 *
 * Credentials are encrypted as the Microsoft refresh token is (token-cipher.ts,
 * a per-user key), never logged and never answered back. Pure (no esm.sh), so
 * Node tests can import it.
 */

import { APP_TOKEN_REFUSAL, type UserVerifier, verifiedPerson } from "../_shared/app-token.ts";
import { type CaldavDescriptor, caldavCredentialKey, readCaldavDescriptor } from "../_shared/caldav.ts";
import { icsFeedKey, normalizeIcsUrl } from "../_shared/ics-feed.ts";
import { encryptToken } from "../_shared/token-cipher.ts";

type DbError = { message: string } | null;
type CredentialProvider = "caldav" | "ics";

export type LiveAccountRow = { id: string; provider: string; external_id: string; sync_token: string | null };

export type CredentialRow = {
  user_id: string;
  provider: CredentialProvider;
  account_key: string;
  access_token_enc: string;
  refresh_token_enc: string;
  token_expiry?: null;
  updated_at?: string;
};

export interface CaldavWebDeps {
  auth: UserVerifier<{ id: string }>;
  encryptionSecret: string;
  /** The caller's live CalDAV and ICS calendar accounts (owner = them, not removed). */
  accounts(userId: string): Promise<LiveAccountRow[]>;
  /** The account_keys of the caller's stored credentials of one provider. */
  storedKeys(userId: string, provider: CredentialProvider): Promise<string[]>;
  save(row: CredentialRow): Promise<{ error: DbError }>;
  remove(userId: string, provider: CredentialProvider, accountKey: string): Promise<{ error: DbError }>;
  /** Whether the server takes the password (caldav.ts caldavCheck). */
  check(desc: CaldavDescriptor, password: string): Promise<"ok" | "auth_failed" | "unreachable">;
  /** Whether the address answers a calendar (ics-feed.ts icsCheck). */
  checkIcs(url: string): Promise<"ok" | "unreachable">;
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

/** The caller's own live calendar of this provider. */
async function ownAccount(deps: CaldavWebDeps, uid: string, accountId: unknown, provider: CredentialProvider) {
  if (typeof accountId !== "string" || !accountId) return null;
  return (await deps.accounts(uid)).find((a) => a.id === accountId && a.provider === provider) ?? null;
}

/** The stored credential's key for a calendar row; null when it has none. */
function credentialKey(row: LiveAccountRow): { provider: CredentialProvider; key: string } | null {
  if (row.provider === "ics") return row.external_id ? { provider: "ics", key: row.external_id } : null;
  if (row.provider !== "caldav") return null;
  const desc = readCaldavDescriptor(row.sync_token);
  return desc ? { provider: "caldav", key: caldavCredentialKey(desc.serverUrl, desc.username) } : null;
}

async function saveEncrypted(
  deps: CaldavWebDeps,
  uid: string,
  provider: CredentialProvider,
  key: string,
  secret: string,
): Promise<Response> {
  const saved = await deps.save({
    user_id: uid,
    provider,
    account_key: key,
    // NOT NULL on the table; these credentials have no access token.
    access_token_enc: "",
    refresh_token_enc: await encryptToken(secret, deps.encryptionSecret, uid),
    token_expiry: null,
    updated_at: (deps.now?.() ?? new Date()).toISOString(),
  });
  if (saved.error) {
    console.error("[calendar-live-web] save failed:", provider, saved.error.message);
    return json({ error: "save_failed" }, 500);
  }
  return json({ ok: true });
}

async function store(deps: CaldavWebDeps, uid: string, body: Record<string, unknown>): Promise<Response> {
  if (!deps.encryptionSecret) return json({ error: "not_configured" }, 503);
  const row = await ownAccount(deps, uid, body.accountId, "caldav");
  const desc = row ? readCaldavDescriptor(row.sync_token) : null;
  if (!desc) return json({ error: "account_not_found" }, 404);
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || password.length > 1024) return json({ error: "bad_password" }, 400);
  const verdict = await deps.check(desc, password);
  if (verdict === "auth_failed") return json({ error: "caldav_auth_failed" }, 409);
  if (verdict !== "ok") return json({ error: "caldav_unreachable" }, 502);
  return saveEncrypted(deps, uid, "caldav", caldavCredentialKey(desc.serverUrl, desc.username), password);
}

async function storeIcs(deps: CaldavWebDeps, uid: string, body: Record<string, unknown>): Promise<Response> {
  if (!deps.encryptionSecret) return json({ error: "not_configured" }, 503);
  const row = await ownAccount(deps, uid, body.accountId, "ics");
  if (!row) return json({ error: "account_not_found" }, 404);
  const url = typeof body.url === "string" && body.url.length <= 4096 ? normalizeIcsUrl(body.url) : null;
  if (!url) return json({ error: "bad_url" }, 400);
  // Only the address this calendar was added with: another feed would fill its mirror with someone else's events.
  if ((await icsFeedKey(url)) !== row.external_id) return json({ error: "ics_url_mismatch" }, 409);
  if ((await deps.checkIcs(url)) !== "ok") return json({ error: "ics_unreachable" }, 502);
  return saveEncrypted(deps, uid, "ics", row.external_id, url);
}

async function status(deps: CaldavWebDeps, uid: string): Promise<Response> {
  const [caldav, ics] = await Promise.all([deps.storedKeys(uid, "caldav"), deps.storedKeys(uid, "ics")]);
  const stored = { caldav: new Set(caldav), ics: new Set(ics) };
  const live: string[] = [];
  for (const row of await deps.accounts(uid)) {
    const cred = credentialKey(row);
    if (cred && stored[cred.provider].has(cred.key)) live.push(row.id);
  }
  return json({ live });
}

async function forget(deps: CaldavWebDeps, uid: string, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.accountId === "string" ? body.accountId : "";
  const row = id ? (await deps.accounts(uid)).find((a) => a.id === id) : undefined;
  const cred = row ? credentialKey(row) : null;
  if (!cred) return json({ error: "account_not_found" }, 404);
  const removed = await deps.remove(uid, cred.provider, cred.key);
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
    case "store_ics":
      return storeIcs(deps, uid, body);
    case "status":
      return status(deps, uid);
    case "forget":
      return forget(deps, uid, body);
    default:
      return json({ error: "unknown_action" }, 400);
  }
}

/**
 * calendar-sync (booking-live-availability): keeps calendars synced with
 * nobody's app open. pg_cron calls it every 5 minutes (calendar_sync__kick in
 * 20261201108000_calendar_server_sync.sql) with the header
 * `x-calendar-sync-secret`, read from Vault (`calendar_sync_secret`) and
 * compared here with the function secret CALENDAR_SYNC_SECRET. No user JWT:
 * deploy with --no-verify-jwt. The work is in ../_shared/calendar-server-sync.ts.
 *
 *   POST {} → 200 { claimed, synced, superseded, gone, reauth, skipped, failed, unstarted }
 *   401 wrong secret · 503 not configured
 */

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import { googleAccountRef } from "../_shared/booking-live.ts";
import { CaldavAuthFailed, caldavCredentialKey, caldavResources, readCaldavDescriptor } from "../_shared/caldav.ts";
import {
  type ClaimedAccount,
  type ProviderRead,
  runServerSync,
  SERVER_SYNC,
  type ServerSyncDeps,
} from "../_shared/calendar-server-sync.ts";
import type { FeedWindow } from "../_shared/calendar-feed.ts";
import { icsResources } from "../_shared/ics-feed.ts";
import { googleAccountFeed, googleUserEmail, listGoogleCalendars } from "../_shared/google-calendar.ts";
import { googleAccessOutcome, googleClients } from "../_shared/google-token.ts";
import {
  type MicrosoftClient,
  microsoftAccessOutcome,
  microsoftAccountFeed,
  outlookAccountEmail,
} from "../_shared/microsoft-calendar.ts";
import { secretMatches } from "../_shared/purge-deleted.ts";
import { safeErrorCode } from "../_shared/safe-fetch.ts";
import { getDefaultSecretKey } from "../_shared/secret-keys.ts";
import { decryptToken } from "../_shared/token-cipher.ts";
import { recordGoogleAccess } from "../calendar-google-web/accounts.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ENC = Deno.env.get("MODUO_TOKEN_ENCRYPTION_SECRET") ?? "";
const GOOGLE_CLIENTS = googleClients((name) => Deno.env.get(name));
const MICROSOFT_CLIENT: MicrosoftClient = {
  id: Deno.env.get("MICROSOFT_CALENDAR_WEB_CLIENT_ID") ?? "",
  secret: Deno.env.get("MICROSOFT_CALENDAR_WEB_CLIENT_SECRET") ?? "",
};
/** One account's provider read may take this long before it counts as failed. */
const READ_TIMEOUT_MS = 45_000;
const MIRROR_PAGE = 1000;
const MIRROR_PAGES = 50;

const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * A database refusal as a fixed code; its message (never a credential: the
 * functions it calls take none) goes to the log only. Nothing here logs or
 * stores a feed's address, a password or an Authorization header: provider
 * failures reach calendar_server_sync only as codes (safeErrorCode).
 */
function dbFailure(code: string, detail: string): Error {
  console.error(`[calendar-sync] ${code}:`, detail);
  return new Error(code);
}

type TokenRow = {
  id: string;
  account_key: string | null;
  refresh_token_enc: string | null;
  access_token_enc: string | null;
  token_expiry: string | null;
};

async function tokenRow(db: SupabaseClient, userId: string, provider: string, key: string): Promise<TokenRow | null> {
  const res = await db
    .from("user_integrations")
    .select("id, account_key, refresh_token_enc, access_token_enc, token_expiry")
    .eq("user_id", userId)
    .eq("provider", provider);
  if (res.error) throw dbFailure("tokens_read_failed", res.error.message);
  const rows = (res.data ?? []) as TokenRow[];
  // Google and Outlook keys are emails (any case); CalDAV and ICS keys are exact.
  const exact = provider === "caldav" || provider === "ics";
  const keyed = rows.find((row) =>
    exact ? row.account_key === key : (row.account_key ?? "").toLowerCase() === key.toLowerCase(),
  );
  if (keyed) return keyed;
  return provider === "google_calendar" && rows.length === 1 && !rows[0].account_key ? rows[0] : null;
}

function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what}_timed_out`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function readGoogle(db: SupabaseClient, account: ClaimedAccount, window: FeedWindow): Promise<ProviderRead> {
  const ref = googleAccountRef(account.external_id);
  if (!ref) return { kind: "skipped", reason: "bad_account" };
  const row = await tokenRow(db, account.owner_id, "google_calendar", ref.email);
  if (!row) return { kind: "skipped", reason: "no_server_token" };
  const outcome = await googleAccessOutcome({ db, encSecret: ENC, clients: GOOGLE_CLIENTS }, account.owner_id, row);
  if (outcome.kind === "revoked") {
    // Marks every calendar of the login reauth, as calendar-google-web does.
    await recordGoogleAccess(db, account.owner_id, ref.email, outcome);
    return { kind: "revoked" };
  }
  if (outcome.kind !== "ok") throw new Error("google_unavailable");
  // A token saved before account keys may be another login's: never sync this one with it.
  if (!row.account_key && (await googleUserEmail(outcome.accessToken))?.toLowerCase() !== ref.email) {
    return { kind: "skipped", reason: "no_server_token" };
  }
  const calendars = ref.calendarId ? [{ id: ref.calendarId }] : await listGoogleCalendars(outcome.accessToken);
  const answer = await googleAccountFeed({
    accessToken: outcome.accessToken,
    email: ref.email,
    calendars,
    cursor: account.provider_cursor,
    window,
  });
  return { kind: "ok", answer };
}

async function readMicrosoft(db: SupabaseClient, account: ClaimedAccount, window: FeedWindow): Promise<ProviderRead> {
  const email = outlookAccountEmail(account.external_id);
  if (!email) return { kind: "skipped", reason: "bad_account" };
  const row = await tokenRow(db, account.owner_id, "microsoft_calendar", email);
  if (!row) return { kind: "skipped", reason: "no_server_token" };
  const outcome = await microsoftAccessOutcome({ db, encSecret: ENC, client: MICROSOFT_CLIENT }, account.owner_id, row);
  if (outcome.kind === "revoked") return { kind: "revoked" };
  if (outcome.kind !== "ok") throw new Error("outlook_unavailable");
  // Tagged with the account id as stored (the desktop keeps Microsoft's casing).
  const answer = await microsoftAccountFeed({
    accessToken: outcome.accessToken,
    accountId: account.external_id,
    cursor: account.provider_cursor,
    window,
  });
  return { kind: "ok", answer };
}

async function readCaldav(db: SupabaseClient, account: ClaimedAccount, window: FeedWindow): Promise<ProviderRead> {
  const desc = readCaldavDescriptor(account.sync_token);
  if (!desc) return { kind: "skipped", reason: "no_descriptor" };
  const key = caldavCredentialKey(desc.serverUrl, desc.username);
  const row = await tokenRow(db, account.owner_id, "caldav", key);
  if (!row?.refresh_token_enc) return { kind: "skipped", reason: "no_server_password" };
  const password = await decryptToken(row.refresh_token_enc, ENC, account.owner_id);
  try {
    const resources = await caldavResources(desc, password, window);
    return { kind: "ok", answer: { kind: "snapshot", resources } };
  } catch (err) {
    if (!(err instanceof CaldavAuthFailed) || err.status !== 401) throw err;
    // The server's copy is wrong (the password changed): drop it, so the
    // booking link editor asks again, unless the host stored a new one since.
    // The desktop's keychain copy may still work, so the account itself isn't
    // marked reauth.
    await db.from("user_integrations").delete().eq("id", row.id).eq("refresh_token_enc", row.refresh_token_enc);
    return { kind: "skipped", reason: "caldav_password_refused" };
  }
}

async function readIcs(db: SupabaseClient, account: ClaimedAccount): Promise<ProviderRead> {
  const row = await tokenRow(db, account.owner_id, "ics", account.external_id);
  if (!row?.refresh_token_enc) return { kind: "skipped", reason: "no_server_address" };
  const url = await decryptToken(row.refresh_token_enc, ENC, account.owner_id);
  return { kind: "ok", answer: { kind: "snapshot", resources: await icsResources(url) } };
}

function deps(db: SupabaseClient): ServerSyncDeps & { claim(limit: number): Promise<ClaimedAccount[]> } {
  return {
    now: () => new Date(),
    async claim(limit) {
      const res = await db.rpc("calendar_sync__claim", {
        p_limit: limit,
        p_lease_seconds: SERVER_SYNC.leaseSeconds,
        p_min_age_seconds: SERVER_SYNC.minAgeSeconds,
      });
      if (res.error) throw dbFailure("claim_failed", res.error.message);
      return (res.data ?? []) as ClaimedAccount[];
    },
    read(account, window) {
      const read =
        account.provider === "google"
          ? readGoogle(db, account, window)
          : account.provider === "microsoft"
            ? readMicrosoft(db, account, window)
            : account.provider === "caldav"
              ? readCaldav(db, account, window)
              : account.provider === "ics"
                ? readIcs(db, account)
                : Promise.resolve<ProviderRead>({ kind: "skipped", reason: "provider" });
      return withTimeout(read, READ_TIMEOUT_MS, "provider_read");
    },
    async mirrored(account, since) {
      const out: { externalEventId: string | null; externalSeriesId: string | null; calendarId: string; startsAt: string; endsAt: string }[] = [];
      for (let page = 0; page < MIRROR_PAGES; page++) {
        const from = page * MIRROR_PAGE;
        const res = await db
          .from("calendar_events")
          .select("id, external_event_id, external_series_id, calendar_id, start_time, end_time")
          .eq("source_account_id", account.id)
          .is("deleted_at", null)
          .not("external_event_id", "is", null)
          .gte("end_time", since)
          .order("id")
          .range(from, from + MIRROR_PAGE - 1);
        if (res.error) throw dbFailure("mirror_read_failed", res.error.message);
        const rows = (res.data ?? []) as Record<string, string | null>[];
        for (const row of rows) {
          out.push({
            externalEventId: row.external_event_id,
            externalSeriesId: row.external_series_id,
            calendarId: row.calendar_id ?? "",
            startsAt: String(row.start_time),
            endsAt: String(row.end_time),
          });
        }
        if (rows.length < MIRROR_PAGE) return out;
      }
      // Fewer rows only means fewer deletions inferred: the safe side.
      return out;
    },
    async write(account, plan) {
      const res = await db.rpc("calendar_sync__write", {
        p_account_id: account.id,
        p_expected_cursor: plan.expectedCursor,
        p_cursor: plan.cursor ?? null,
        p_events: plan.events,
        p_deleted_external_ids: plan.deletedExternalIds,
        p_removals: plan.unloaded,
        p_keep_cursor: plan.cursor === undefined,
      });
      if (res.error) throw dbFailure("write_failed", res.error.message);
      const out = res.data as string;
      if (out !== "written" && out !== "superseded" && out !== "gone") throw new Error("write_unexpected_answer");
      return out;
    },
    async finish(account, outcome) {
      const res = await db.rpc("calendar_sync__finish", {
        p_account_id: account.id,
        p_outcome: outcome.kind,
        p_error: outcome.error ?? null,
      });
      if (res.error) console.error("[calendar-sync] finish failed:", account.id, res.error.message);
    },
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const expected = Deno.env.get("CALENDAR_SYNC_SECRET") ?? "";
  if (!expected || !ENC) return json({ error: "not_configured" }, 503);
  if (!secretMatches(req.headers.get("x-calendar-sync-secret") ?? "", expected)) {
    return json({ error: "unauthorized" }, 401);
  }
  const db = createClient(SUPABASE_URL, getDefaultSecretKey(), { auth: { persistSession: false } });
  try {
    const summary = await runServerSync(deps(db));
    console.log(JSON.stringify({ calendar_sync: summary }));
    return json(summary);
  } catch (err) {
    console.error("[calendar-sync] run failed:", safeErrorCode(err, "run_failed"));
    return json({ error: "run_failed" }, 500);
  }
});

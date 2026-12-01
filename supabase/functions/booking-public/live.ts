/**
 * booking-public's live busy read (booking-live-availability): the host's
 * provider sources (_shared/booking-live.ts) wired to their stored credentials,
 * behind a minute-long cache per host, link and range. A booking reads fresh.
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2?target=deno";

import {
  caldavLiveSource,
  icsLiveSource,
  googleLiveSource,
  type LiveAccount,
  type LiveBusySource,
  LiveBusyCache,
  cachedLiveRead,
  liveCacheKey,
  liveRange,
  type LiveRead,
  microsoftLiveSource,
  readLiveBusy,
} from "../_shared/booking-live.ts";
import { caldavBusy, caldavCredentialKey } from "../_shared/caldav.ts";
import { icsBusy } from "../_shared/ics-feed.ts";
import { googleFreeBusyCalendars, googleUserEmail, listGoogleCalendars } from "../_shared/google-calendar.ts";
import { type GoogleClient, googleAccessOutcome, type GoogleTokenRow } from "../_shared/google-token.ts";
import {
  listMicrosoftCalendars,
  microsoftAccessOutcome,
  microsoftCalendarBusy,
  type MicrosoftClient,
} from "../_shared/microsoft-calendar.ts";
import { decryptToken } from "../_shared/token-cipher.ts";
import { zonedTimeToUtc } from "../../../apps/app/src/features/calendar/booking/slots.ts";

const MICROSOFT_CLIENT: MicrosoftClient = {
  id: Deno.env.get("MICROSOFT_CALENDAR_WEB_CLIENT_ID") ?? "",
  secret: Deno.env.get("MICROSOFT_CALENDAR_WEB_CLIENT_SECRET") ?? "",
};
/** A host's live busy read answers page loads for a minute (booking-live.ts); a booking reads fresh. */
const LIVE_CACHE = new LiveBusyCache();

type Secrets = { encSecret: string; googleClients: GoogleClient[] };
type HostLink = {
  id: string;
  owner_user_id: string;
  host_timezone: string;
  duration_minutes: number;
  buffer_before_minutes: number;
  buffer_after_minutes: number;
};

type TokenRow = GoogleTokenRow & { account_key: string | null };

/**
 * The host's live busy sources (booking-live.ts): Google freeBusy and Outlook's
 * calendarView through their stored tokens, and CalDAV through a password the
 * host gave for live availability. Token rows are read once per source.
 */
function hostSources(db: SupabaseClient, hostId: string, secrets: Secrets): LiveBusySource[] {
  const ENC = secrets.encSecret;
  const rows = new Map<string, Promise<TokenRow[]>>();
  const integrations = (provider: string) => {
    let pending = rows.get(provider);
    if (!pending) {
      pending = Promise.resolve(
        db
          .from("user_integrations")
          .select("id, account_key, refresh_token_enc, access_token_enc, token_expiry")
          .eq("user_id", hostId)
          .eq("provider", provider),
      ).then((res) => (res.error ? [] : ((res.data ?? []) as TokenRow[])));
      rows.set(provider, pending);
    }
    return pending;
  };
  const keyed = async (provider: string, key: string) => {
    const list = await integrations(provider);
    return (
      list.find((row) => (row.account_key ?? "").toLowerCase() === key) ??
      // A Google token saved before account keys: one row, key blank.
      (provider === "google_calendar" && list.length === 1 && !list[0].account_key ? list[0] : null)
    );
  };
  return [
    googleLiveSource({
      async tokenFor(email) {
        const row = await keyed("google_calendar", email);
        if (!row) return null;
        const outcome = await googleAccessOutcome({ db, encSecret: ENC, clients: secrets.googleClients }, hostId, row);
        if (outcome.kind !== "ok") return null;
        // A token saved before account keys may be another login's: only its own login's.
        if (!row.account_key && (await googleUserEmail(outcome.accessToken))?.toLowerCase() !== email) return null;
        return outcome.accessToken;
      },
      listCalendars: async (token, signal) => (await listGoogleCalendars(token, signal)).map((cal) => cal.id),
      freeBusy: (token, ids, range, signal) =>
        googleFreeBusyCalendars(token, ids, range.timeMin, range.timeMax, signal),
    }),
    microsoftLiveSource({
      async tokenFor(email) {
        const row = await keyed("microsoft_calendar", email);
        if (!row) return null;
        const outcome = await microsoftAccessOutcome({ db, encSecret: ENC, client: MICROSOFT_CLIENT }, hostId, row);
        return outcome.kind === "ok" ? outcome.accessToken : null;
      },
      listCalendars: async (token) => (await listMicrosoftCalendars(token)).map((cal) => cal.id),
      calendarBusy: (token, calendarId, range, signal) =>
        microsoftCalendarBusy({
          accessToken: token,
          calendarId,
          timeMin: range.timeMin,
          timeMax: range.timeMax,
          signal,
          allDay: (ymd) => {
            const [y, m, d] = ymd.split("-").map(Number);
            return zonedTimeToUtc(y, m, d, 0, 0, range.zone).toISOString();
          },
        }),
    }),
    caldavLiveSource({
      async passwordFor(desc) {
        const key = caldavCredentialKey(desc.serverUrl, desc.username);
        const row = (await integrations("caldav")).find((r) => r.account_key === key);
        if (!row?.refresh_token_enc || !ENC) return null;
        return await decryptToken(row.refresh_token_enc, ENC, hostId).catch(() => null);
      },
      busy: (desc, password, range, signal) => caldavBusy(desc, password, range, { signal }),
    }),
    icsLiveSource({
      async urlFor(account) {
        const row = (await integrations("ics")).find((r) => r.account_key === account.external_id);
        if (!row?.refresh_token_enc || !ENC) return null;
        return await decryptToken(row.refresh_token_enc, ENC, hostId).catch(() => null);
      },
      busy: (url, range, signal) => icsBusy(url, range, { signal }),
    }),
  ];
}

/** The host's live busy read for the window, from the minute-long cache unless `fresh` (a booking). */
export async function hostLive(
  db: SupabaseClient,
  host: { link: HostLink; accounts: readonly LiveAccount[]; ids: ReadonlySet<string> },
  span: { from: Date; to: Date; fresh: boolean },
  secrets: Secrets,
): Promise<LiveRead> {
  const { link, accounts, ids } = host;
  // Padded by the link's buffers and length, as the mirror read is padded by a
  // day: an event just before the first slot or past the last still counts.
  const before = (link.buffer_before_minutes ?? 0) * 60_000;
  const after = ((link.buffer_after_minutes ?? 0) + (link.duration_minutes ?? 0)) * 60_000;
  const range = liveRange(
    new Date(span.from.getTime() - before),
    new Date(span.to.getTime() + after),
    link.host_timezone || "UTC",
  );
  const counted = accounts.filter((a) => ids.has(a.id)).map((a) => a.id);
  const key = liveCacheKey(link.id, link.owner_user_id, counted, range);
  return cachedLiveRead(LIVE_CACHE, key, span.fresh, () =>
    readLiveBusy(accounts, ids, hostSources(db, link.owner_user_id, secrets), range),
  );
}


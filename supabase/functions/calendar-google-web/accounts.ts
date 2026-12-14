/**
 * Calendar accounts for calendar-google-web: the status action's calendar rows
 * and the reauth mark of a Google login. Pure (no esm.sh imports) so Node tests
 * can import it.
 */

import type { GoogleCalendarInfo } from "../_shared/google-calendar.ts";
import type { GoogleAccessOutcome } from "../_shared/google-token.ts";

export type StatusCalendar = {
  email: string;
  accountId: string;
  summary: string;
  googleCalendarId: string;
  primary: boolean;
  readOnly: boolean;
};

const READ_ONLY_ROLES = new Set(["reader", "freeBusyReader"]);

/** One login's calendars, primary first; an empty list is the primary calendar, writable. */
export function statusCalendars(email: string, listed: GoogleCalendarInfo[]): StatusCalendar[] {
  if (listed.length === 0) {
    return [
      {
        email,
        accountId: `google:${email}:primary`,
        summary: email,
        googleCalendarId: "primary",
        primary: true,
        readOnly: false,
      },
    ];
  }
  return [...listed]
    .sort((a, b) => Number(b.primary) - Number(a.primary))
    .map((cal) => ({
      email,
      accountId: `google:${email}:${cal.id}`,
      summary: cal.summary,
      googleCalendarId: cal.id,
      primary: cal.primary,
      readOnly: READ_ONLY_ROLES.has(cal.accessRole),
    }));
}

type RpcDb = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error?: unknown } | unknown>;
};

/** Marks a revoked login's calendars reauth, or clears it on a working token. Never throws. */
export async function recordGoogleAccess(
  db: RpcDb,
  userId: string,
  email: string,
  outcome: GoogleAccessOutcome,
): Promise<void> {
  if (outcome.kind === "unavailable" || !email) return;
  const revoked = outcome.kind === "revoked";
  try {
    const res = (await db.rpc("calendar_op__google_reauth", {
      p_owner_id: userId,
      p_email: email.toLowerCase(),
      p_reauth: revoked,
      p_error: revoked ? outcome.reason : null,
    })) as { error?: { message?: string } | null } | null;
    if (res?.error) console.error("[calendar-google-web] reauth mark refused:", res.error.message ?? res.error);
  } catch (err) {
    console.error("[calendar-google-web] reauth mark failed:", err instanceof Error ? err.message : err);
  }
}

/** What one stored row's token gives right now: a login and token, revoked, or unusable for now. */
export type RowAccess = { accessToken: string; email: string } | "revoked" | "unavailable";

/**
 * One login's access. Not connected only when no row for it holds a refresh token;
 * a row whose token can't be used right now (a Google blip, a failed decrypt, no
 * client to refresh it) is unavailable (503), so a sync error stays quiet.
 */
export type AccountAccess =
  | { kind: "ok"; accessToken: string }
  | { kind: "revoked" }
  | { kind: "unavailable" }
  | { kind: "not_connected" };

type KeyedRow = { account_key: string | null; refresh_token_enc: string | null };

/** What one row says about the wanted login: an answer, "unusable" (its token, not now), or nothing. */
function rowVerdict(row: KeyedRow, access: RowAccess, wanted: string): AccountAccess | "unusable" | null {
  const mine = (row.account_key ?? "").toLowerCase() === wanted;
  if (access === "revoked") return mine ? { kind: "revoked" } : null;
  if (access === "unavailable") return mine && row.refresh_token_enc ? "unusable" : null;
  return access.email.toLowerCase() === wanted ? { kind: "ok", accessToken: access.accessToken } : null;
}

/** A token saved before account_key existed: one row, email still blank until refresh. */
function legacyVerdict(row: KeyedRow, access: RowAccess): AccountAccess | "unusable" | null {
  if (access === "revoked") return null;
  if (access === "unavailable") return row.refresh_token_enc ? "unusable" : null;
  return { kind: "ok", accessToken: access.accessToken };
}

export async function accountAccess<R extends KeyedRow>(
  rows: R[],
  email: string,
  accessFor: (row: R) => Promise<RowAccess>,
): Promise<AccountAccess> {
  const wanted = email.toLowerCase();
  let unusable = false;
  const answers: RowAccess[] = [];
  for (const row of rows) {
    const access = await accessFor(row);
    answers.push(access);
    const verdict = rowVerdict(row, access, wanted);
    if (verdict === "unusable") unusable = true;
    else if (verdict) return verdict;
  }
  if (rows.length === 1 && !rows[0].account_key) {
    const verdict = legacyVerdict(rows[0], answers[0]);
    if (verdict === "unusable") unusable = true;
    else if (verdict) return verdict;
  }
  return unusable ? { kind: "unavailable" } : { kind: "not_connected" };
}

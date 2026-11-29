/**
 * Account deletion's email step (TX-8, T25), split out of account-erasure.ts:
 * the address's email records go before the auth delete; after it, the "account
 * deleted" email (A2) goes out directly, then the do-not-email entry goes. See the
 * order and its reasons in account-erasure.ts.
 */

import type { AccountUser, DbFilter, ErasureDb } from "./account-erasure.ts";
import type { AccountDeletedData } from "./email/templates/account-deleted.ts";

/** What sending A2 needs: the template's data plus the account it was for. */
export type FarewellEmail = AccountDeletedData & { userId: string };

export type ErasureFarewell = { send(email: FarewellEmail): Promise<void> };

/** A2's data, or null when no A2 goes out (no confirmed address, or it's on the
 *  do-not-email list). */
export async function farewellFacts(
  db: ErasureDb,
  user: AccountUser,
  hadBilling: boolean,
  warnings: string[],
): Promise<FarewellEmail | null> {
  const email = user.email;
  if (!email) return null;
  const suppressed = await db.from("email_suppressions").select("email").eq("email", email);
  if (suppressed.error) throw new Error(`email_suppressions: ${suppressed.error.message}`);
  if (((suppressed.data ?? []) as unknown[]).length > 0) {
    warnings.push("farewell_skipped_suppressed");
    return null;
  }
  // Only for the date's day; a failed read must not hold the deletion up.
  const prefs = await db.from("user_preferences").select("time_zone").eq("user_id", user.id);
  const zone = prefs.error
    ? null
    : (((prefs.data ?? []) as { time_zone: string | null }[])[0]?.time_zone ?? null);
  return {
    userId: user.id,
    email,
    deletedAt: new Date().toISOString(),
    zone,
    hadBilling,
  };
}

/** Every email record of the account and its address but the do-not-email entry.
 *  Outbox rows to the account's id would go in the daily purge an hour later; rows to
 *  the address with no account id (a waitlist invite) would stay 30 days, so both go
 *  now. So do rows to other people that name this address in their payload: an
 *  invite the person sent (B3 `inviter_email`) and the owner and removal notices
 *  (B4/B5 `by_email`, TX-7); a queued one is dropped rather than sent naming a
 *  deleted account. */
export async function deleteEmailRecords(db: ErasureDb, user: AccountUser): Promise<void> {
  const email = user.email;
  await deleteRows(db, "email_outbox", (q) => q.eq("to_user_id", user.id));
  await deleteRows(db, "email_subscriptions", (q) => q.eq("user_id", user.id));
  if (!email) return;
  await deleteRows(db, "email_outbox", (q) => q.eq("to_email", email));
  await deleteRows(db, "email_subscriptions", (q) => q.eq("email", email));
  for (const field of PAYLOAD_ADDRESS_FIELDS) {
    await deleteRows(db, "email_outbox", (q) => q.eq(`payload->>${field}`, email));
  }
}

/** Payload fields that hold an address other than the recipient's (TX-7's B3–B5). */
const PAYLOAD_ADDRESS_FIELDS = ["inviter_email", "by_email"] as const;

/** After the auth delete and A2: the address's do-not-email entry. Never throws. A
 *  bounce or complaint on A2 itself doesn't bring it back (resend-webhook.ts). */
export async function forgetSuppression(db: ErasureDb, email: string | null, warnings: string[]): Promise<void> {
  if (!email) return;
  try {
    await deleteRows(db, "email_suppressions", (q) => q.eq("email", email));
  } catch (err) {
    warnings.push(`suppression_not_erased: ${errorMessage(err)}`);
  }
}

/** After the auth delete: never throws, the account is already gone. */
export async function sendFarewell(
  farewell: ErasureFarewell | null,
  email: FarewellEmail | null,
  warnings: string[],
): Promise<void> {
  if (!email) return;
  if (!farewell) {
    warnings.push("farewell_not_configured");
    return;
  }
  try {
    await farewell.send(email);
  } catch (err) {
    warnings.push(`farewell_failed: ${errorMessage(err)}`);
  }
}

async function deleteRows(
  db: ErasureDb,
  table: string,
  where: (q: DbFilter) => DbFilter,
): Promise<void> {
  const { error } = await where(db.from(table).delete());
  if (error) throw new Error(`${table}: ${error.message}`);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

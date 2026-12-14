/**
 * Account deletion's part of Tobi's ledger (AO-S3), split out of
 * account-erasure.ts: waitlist_bumps holds a keyed hash of the address, never the
 * address, so the row is found by hashing the account's email the same way
 * waitlist-bump does (_shared/waitlist-bump.ts).
 */

import type { ErasureDb } from "./account-erasure.ts";

/** Deletes the address's ledger row. `email` is already trimmed and lowercased. */
export async function deleteWaitlistBump(
  db: ErasureDb,
  hashEmail: ((email: string) => Promise<string>) | null,
  email: string,
  warnings: string[],
): Promise<void> {
  if (!hashEmail) {
    warnings.push("waitlist_bump_hash_not_configured");
    return;
  }
  const hash = await hashEmail(email);
  const { error } = await db.from("waitlist_bumps").delete().eq("email_hash", hash);
  // Before AO-S3's migration there is no table, so nothing to remove.
  if (error && error.code !== "42P01" && error.code !== "PGRST205") {
    throw new Error(`waitlist_bumps: ${error.message}`);
  }
}

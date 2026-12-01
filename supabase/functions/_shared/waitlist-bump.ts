/**
 * The keyed hashes behind Tobi's bump (AO-S3, specs/auth-onboarding.md call 35a).
 *
 * public.waitlist_bumps remembers which addresses Tobi was asked about without
 * holding the addresses: each is HMAC-SHA256 of the trimmed, lowercased address,
 * keyed with the project's secret key. waitlist-bump writes it; delete-account
 * computes the same hash to remove an account's row (account-erasure.ts).
 * The per-IP rate limit uses its own hash, so the bump's ledger can't be joined
 * with waitlist-join's.
 *
 * Plain TypeScript (Web Crypto only), so the unit tests run it under rstest.
 * Rotating the secret key changes every hash: existing rows stop matching, so
 * those addresses answer "first" again (S6c) without moving, since a waitlist
 * row moves only once (bumped_at). Rows expire after 12 months anyway.
 */

const keys = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    keys.set(secret, key);
  }
  return key;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  if (!secret) throw new Error("waitlist-bump: no secret key to hash with");
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The ledger key for an address: 64 lowercase hex characters. */
export function waitlistBumpEmailHash(secret: string, email: string): Promise<string> {
  return hmacHex(secret, `waitlist-bump:v1:email:${email.trim().toLowerCase()}`);
}

/** The rate-limit key for a caller's IP (see client-ip.ts). */
export function waitlistBumpIpHash(secret: string, ip: string): Promise<string> {
  return hmacHex(secret, `waitlist-bump:v1:ip:${ip}`);
}

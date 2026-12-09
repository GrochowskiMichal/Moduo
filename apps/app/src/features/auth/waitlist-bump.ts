// Tobi's "Good boy" on S6b (AO-S3, call 35a): moves the address that just
// joined the waitlist up 10 places, once (supabase/functions/waitlist-bump).
// Like joinWaitlist: no session, no key; the function lets in only the app's
// and the landing's origins.
//
// AO-8 maps the answer to frames: "first" → S6c, "already" → S6d, "failed" →
// keep the buttons so the person can press again.

import { publicConfig } from "@/lib/public-config";

export type WaitlistBumpResult = "first" | "already" | "failed";

/** The function's address, or null on a build with no Supabase project (never localhost by accident). */
function endpoint(): string | null {
  const base = publicConfig().supabaseUrl;
  return base ? `${base}/functions/v1/waitlist-bump` : null;
}

/**
 * Asks Tobi to move `email` up the waitlist. "first" when this was the first
 * ask for the address, "already" after an earlier one (from any device). The
 * server answers the same for an address that never joined, so this never says
 * whether someone is on the list.
 */
export async function bumpWaitlist(
  email: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WaitlistBumpResult> {
  const url = endpoint();
  if (!url) return "failed";
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      // Only content-type: the function's preflight allows nothing else.
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
    if (!res.ok) return "failed";
    const json = (await res.json().catch(() => null)) as {
      success?: unknown;
      first?: unknown;
    } | null;
    if (json?.success !== true || typeof json.first !== "boolean") return "failed";
    return json.first ? "first" : "already";
  } catch {
    return "failed";
  }
}

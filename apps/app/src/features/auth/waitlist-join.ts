// Joining the waitlist from the sign-in screen (AO-2, S5 → S6). The same public
// function the landing page uses (supabase/functions/waitlist-join), with the
// app's own source. No session, no key: the function runs without JWT checks and
// lets in only the app's and the landing's origins.

import { useRef, useState } from "react";

import { publicConfig } from "@/lib/public-config";

export type WaitlistJoinResult = "joined" | "failed";

/** The function's address, or null on a build with no Supabase project (never localhost by accident). */
function endpoint(): string | null {
  const base = publicConfig().supabaseUrl;
  return base ? `${base}/functions/v1/waitlist-join` : null;
}

/**
 * Adds `email` to the waitlist. `elapsedMs` is how long the sign-in screen has
 * been open: the function quietly drops a join faster than a person could make
 * it, so the caller measures from when the screen mounted, not from S5.
 * Already on the list counts as joined (the function never says otherwise).
 */
export async function joinWaitlist(
  email: string,
  elapsedMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<WaitlistJoinResult> {
  const url = endpoint();
  if (!url) return "failed";
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      // Only content-type: the function's preflight allows nothing else.
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        source: "app",
        // The honeypot a person never fills.
        website: "",
        elapsedMs: Math.max(0, Math.round(elapsedMs)),
      }),
    });
    if (!res.ok) return "failed";
    const json = (await res.json().catch(() => null)) as { success?: unknown } | null;
    return json?.success === true ? "joined" : "failed";
  } catch {
    return "failed";
  }
}

/**
 * S5's "Join the waitlist": one join at a time, timed from when the sign-in
 * screen mounted (the function drops joins faster than a person could make).
 */
export function useWaitlistJoin(onJoined: () => void) {
  const [openedAt] = useState(() => Date.now());
  const [joining, setJoining] = useState(false);
  const [failed, setFailed] = useState(false);
  // A double press sends one join: the guard is set before the first await.
  const inFlight = useRef(false);

  const join = async (email: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setJoining(true);
    setFailed(false);
    const result = await joinWaitlist(email, Date.now() - openedAt);
    inFlight.current = false;
    setJoining(false);
    if (result === "joined") onJoined();
    else setFailed(true);
  };

  return { joining, failed, join, clearFailed: () => setFailed(false) };
}

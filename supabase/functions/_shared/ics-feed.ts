/**
 * ICS subscriptions read by the server (booking-live-availability). Mike's call:
 * calendars are fully synced and their credentials may live on the server, ICS
 * feeds included (a feed's secret address is its credential). The host gives
 * the server a feed's address once, opt-in, when a booking link counts it
 * (calendar-live-web); it is kept encrypted on user_integrations (provider ics,
 * account_key the calendar row's feed id) and erased with the account or the
 * calendar. The desktop keychain keeps its own copy.
 *
 * A feed is fetched whole through safeFetch (https only, never a private
 * address, at most 3 redirects, capped size and time) and read by the app's ICS
 * mapper, as the desktop reads it (caldav.rs calendar_ics_fetch).
 */

import { icsBusyBlocks, type Busy } from "./caldav.ts";
import { type Resolver, ResponseTooLarge, safeFetch, UnsafeDestination } from "./safe-fetch.ts";

type Opts = { fetch?: typeof fetch; resolve?: Resolver; signal?: AbortSignal };

/**
 * A feed address as the desktop normalizes it (caldav.rs normalize_secure_url):
 * trimmed, webcal:// read as https://, a bare host given https://; anything not
 * https is refused (null).
 */
export function normalizeIcsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  let candidate: string;
  if (lower.startsWith("webcal://")) candidate = `https://${trimmed.slice("webcal://".length)}`;
  else if (lower.startsWith("https://")) candidate = trimmed;
  else if (trimmed.includes("://")) return null;
  else candidate = `https://${trimmed}`;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * The calendar row's feed id for an address (caldav.rs ics_feed_key: the first
 * 96 bits of its SHA-256, base64url), so a stored address is matched to the
 * calendar it was added as.
 */
export async function icsFeedKey(normalizedUrl: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalizedUrl)));
  let bin = "";
  for (const byte of digest.slice(0, 12)) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The whole feed as one resource (`[{ ics }]`, as the desktop hands it to the mapper). Throws on any refusal. */
export async function icsResources(url: string, opts: Opts = {}): Promise<{ ics: string }[]> {
  // Only fixed codes: the address is the feed's secret and must never reach a log or a row.
  const res = await safeFetch(url, { method: "GET", signal: opts.signal }, { fetch: opts.fetch, resolve: opts.resolve }).catch(
    (err: unknown) => {
      if (err instanceof UnsafeDestination) throw new Error("ics_unsafe_destination");
      if (err instanceof ResponseTooLarge) throw new Error("ics_too_large");
      throw new Error("ics_unreachable");
    },
  );
  if (res.status < 200 || res.status >= 300) throw new Error(`ics_fetch_failed:${res.status}`);
  return [{ ics: res.text }];
}

/** The feed's busy blocks in the range, read live for booking. Throws when it can't read the feed. */
export async function icsBusy(
  url: string,
  range: { timeMin: string; timeMax: string; zone: string },
  opts: Opts = {},
): Promise<Busy[]> {
  return icsBusyBlocks(await icsResources(url, opts), range);
}

/** Whether the address answers a calendar (calendar-live-web's check before storing). */
export async function icsCheck(url: string, opts: Opts = {}): Promise<"ok" | "unreachable"> {
  try {
    const [feed] = await icsResources(url, opts);
    return /BEGIN:VCALENDAR/i.test(feed.ics) ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  }
}

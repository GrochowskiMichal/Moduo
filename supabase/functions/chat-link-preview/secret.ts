/**
 * Links the preview reader never opens (CF-7): one-time and secret links.
 * Reading a page is a plain GET, and a GET can spend a sign-in or invite link,
 * unsubscribe someone, or tell the sender the message was read. So a link
 * gets no preview when
 * - a query parameter's name says it carries a secret (`token`, `code`, `key`,
 *   `sig`, `otp`, `access_token`, … and any `…token` / `…signature`);
 * - a path segment says it's a one-time step (`verify`, `confirm`, `magic`,
 *   `reset`, `unsubscribe`, `invite`, `login`, `signin`, `auth`, `callback`);
 * - a path segment or a query value holds a long random-looking string.
 * Figma, Loom, YouTube, GitHub and Google Docs links that `providers.ts`
 * recognises keep their own ids (long and random by design) and paths; their
 * parameter names are still checked.
 */

import { matchProvider } from "./providers.ts";

const SECRET_PARAMS = new Set([
  "token", "code", "key", "sig", "signature", "auth", "otp", "magic", "verify", "confirm", "reset",
  "unsubscribe", "invite", "session", "access_token",
]);
const ONE_TIME_WORDS = new Set([
  "verify", "confirm", "magic", "reset", "unsubscribe", "invite", "login", "signin", "auth", "callback",
]);
const MIN_SECRET = 24;

function secretParam(name: string): boolean {
  const n = name.toLowerCase();
  return SECRET_PARAMS.has(n) || n.endsWith("token") || n.endsWith("signature");
}

/** A path segment that names a one-time step, alone or as a word ("reset-password"). */
function oneTimeSegment(segment: string): boolean {
  const s = segment.toLowerCase();
  if (ONE_TIME_WORDS.has(s.replace(/[-_.]/g, ""))) return true;
  return s.split(/[-_.]+/).some((word) => ONE_TIME_WORDS.has(word));
}

/** Shannon entropy, in bits per character. */
function entropy(text: string): number {
  const counts = new Map<string, number>();
  for (const c of text) counts.set(c, (counts.get(c) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) bits -= (n / text.length) * Math.log2(n / text.length);
  return bits;
}

/** How often neighbouring characters change class (upper, lower, digit), per character. */
function classChanges(text: string): number {
  const cls = (c: string) => (/[A-Z]/.test(c) ? 0 : /[a-z]/.test(c) ? 1 : 2);
  let changes = 0;
  for (let i = 1; i < text.length; i++) if (cls(text[i]) !== cls(text[i - 1])) changes += 1;
  return changes / text.length;
}

/**
 * A long string that reads as random: hex with digits and letters, or
 * base64url mixing cases and digits (or lower case and many digits) with high
 * entropy. Words, slugs and uuids don't.
 */
export function randomLooking(token: string): boolean {
  if (token.length < MIN_SECRET) return false;
  if (/^[0-9a-f]+$/i.test(token)) return /\d/.test(token) && /[a-f]/i.test(token) && entropy(token) >= 3;
  const bare = token.replace(/[-_]/g, "");
  const upper = /[A-Z]/.test(bare);
  const lower = /[a-z]/.test(bare);
  const digits = bare.match(/\d/g)?.length ?? 0;
  const mixed = upper && lower && digits > 0;
  const lowerAndDigits = !upper && lower && digits >= 4 && bare === token;
  if (!mixed && !lowerAndDigits) return false;
  return entropy(bare) >= 3.5 && classChanges(bare) >= 0.35;
}

function holdsRandom(text: string): boolean {
  for (const m of text.matchAll(/[A-Za-z0-9_-]{24,}/g)) if (randomLooking(m[0])) return true;
  return false;
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** True when the link looks one-time or secret: no preview, nothing read. */
export function looksSecret(url: URL): boolean {
  for (const [name] of url.searchParams) if (secretParam(name)) return true;
  if (matchProvider(url)) return false;
  for (const value of url.searchParams.values()) if (holdsRandom(value)) return true;
  const segments = url.pathname.split("/").filter(Boolean).map(decoded);
  return segments.some((s) => oneTimeSegment(s) || holdsRandom(s));
}

/**
 * Which links chat-link-preview reads, and how one is keyed (CF-7).
 *
 * A link is read only when it is http(s) on its default port, carries no
 * credentials, names a host (no IP literal, no single-label or .localhost
 * name) and isn't Moduo's own (internal links are RF-1's reference chips).
 * Every redirect hop passes the same test (`hopAllowed`), and
 * _shared/safe-fetch.ts refuses any hop whose host resolves to a private,
 * loopback or link-local address.
 */

import type { SafeFetchOptions } from "../_shared/safe-fetch.ts";

export const MAX_URL_LENGTH = 2048;

/** The options every read uses: http allowed, three redirects, each hop checked. */
export const FETCH_OPTIONS: SafeFetchOptions = {
  allowHttp: true,
  maxRedirects: 3,
  allowHop: hopAllowed,
};

/** Query parameters that only track the click: dropped from the cache key and the link we read. */
const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|si|ref_src)$/i;

function isIpLiteral(host: string): boolean {
  if (host.startsWith("[") || host.includes(":")) return true;
  // WHATWG URL already turned decimal, hex and short forms into dotted quads.
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

/** Moduo's own hosts: their links are references, drawn by RF-1. */
export function isModuoHost(host: string): boolean {
  return host === "moduo.app" || host.endsWith(".moduo.app");
}

/** A hop (the first or a redirect target) the reader may take. */
export function hopAllowed(url: URL): boolean {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  if (url.port !== "") return false; // WHATWG URL clears a default port
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  if (isIpLiteral(host)) return false;
  if (!host.includes(".")) return false;
  return true;
}

/** The URL to preview, or null when the link isn't one we read. */
export function previewTarget(raw: string): URL | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!hopAllowed(url)) return null;
  if (isModuoHost(url.hostname.toLowerCase())) return null;
  return url;
}

/** The cache's form of a link: no fragment, no tracking parameters, a lower-case host. */
export function normalizeUrl(url: URL): string {
  const out = new URL(url.href);
  out.hash = "";
  out.hostname = out.hostname.toLowerCase();
  const keep = [...out.searchParams].filter(([k]) => !TRACKING.test(k));
  out.search = "";
  for (const [k, v] of keep) out.searchParams.append(k, v);
  return out.href;
}

/** SHA-256 of the normalized URL, as hex: the cache key and the image's path. */
export async function urlHash(normalized: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

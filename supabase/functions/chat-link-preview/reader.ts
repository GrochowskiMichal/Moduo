/**
 * The function's network reads (CF-7), every one through
 * _shared/safe-fetch.ts: private addresses refused on every hop, sizes capped,
 * time bounded. Every hop, the first and each redirect, also passes url.ts's
 * rules (http(s), default port, a real host name) and secret.ts's: a link that
 * looks one-time or secret is never opened, whether it was posted, redirected
 * to, or named by a page as its image or oEmbed.
 */

import { type Resolver, safeFetchBytes } from "../_shared/safe-fetch.ts";
import { sniffImage } from "./parse.ts";
import type { Reader } from "./preview.ts";
import { looksSecret } from "./secret.ts";
import { FETCH_OPTIONS, hopAllowed } from "./url.ts";

const PAGE_MAX_BYTES = 768 * 1024;
const JSON_MAX_BYTES = 64 * 1024;
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const READ_TIMEOUT_MS = 6_000;
/** Names itself, so a site can tell what reads it; no cookie, no referrer, nothing about the person. */
const USER_AGENT = "Mozilla/5.0 (compatible; ModuoLinkPreview/1.0; +https://moduo.app)";

/** Any hop the reader may take. */
export function hopReadable(url: URL): boolean {
  return hopAllowed(url) && !looksSecret(url);
}

/** A first hop gets the same test as a redirect. */
function firstHop(url: URL): URL {
  if (!hopReadable(url)) throw new Error("hop_refused");
  return url;
}

/** The guarded reads: pages truncated at the cap, JSON and images refused past theirs. */
export function guardedReader(fetchImpl: typeof fetch = fetch, resolve?: Resolver): Reader {
  const base = {
    ...FETCH_OPTIONS,
    allowHop: hopReadable,
    fetch: fetchImpl,
    timeoutMs: READ_TIMEOUT_MS,
    ...(resolve ? { resolve } : {}),
  };
  const headers = (accept: string) => ({ "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en" });
  return {
    async page(url) {
      const res = await safeFetchBytes(
        firstHop(url),
        { headers: headers("text/html,application/xhtml+xml;q=0.9,*/*;q=0.1") },
        { ...base, maxBytes: PAGE_MAX_BYTES, truncate: true },
      );
      return { status: res.status, url: res.url, contentType: res.headers.get("content-type"), bytes: res.bytes };
    },
    async json(url) {
      const res = await safeFetchBytes(
        firstHop(url),
        { headers: headers("application/json") },
        { ...base, maxBytes: JSON_MAX_BYTES },
      );
      if (res.status < 200 || res.status >= 300) throw new Error(`oembed_status:${res.status}`);
      return JSON.parse(new TextDecoder().decode(res.bytes));
    },
    async image(url) {
      try {
        const res = await safeFetchBytes(
          firstHop(url),
          { headers: headers("image/png,image/jpeg,image/gif,image/webp;q=0.9") },
          { ...base, maxBytes: IMAGE_MAX_BYTES },
        );
        if (res.status < 200 || res.status >= 300) return null;
        const type = sniffImage(res.bytes);
        return type ? { bytes: res.bytes, type } : null;
      } catch {
        // Too large, refused or failed: the card goes without an image.
        return null;
      }
    },
  };
}

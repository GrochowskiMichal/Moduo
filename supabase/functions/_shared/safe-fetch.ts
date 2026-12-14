/**
 * Fetching a URL a person supplied (a CalDAV server, an ICS feed) from the
 * server without reaching anything private (booking-live-availability). Every
 * hop: https only, the host resolved (A and AAAA) and refused when any address
 * is loopback, private, link-local (the metadata address 169.254.169.254
 * included), CGNAT, unique-local, multicast, unspecified, or an IPv4-mapped or
 * NAT64 form of one; redirects followed by hand, at most 3, each re-checked
 * (and the caller's `allowHop`, so a password stays on its server); the answer
 * capped in bytes and the whole exchange in time.
 *
 * Left open: a name that resolves to a public address here and to a private one
 * a moment later at fetch time (DNS rebinding). Deno's fetch can't pin the
 * address it checked; Supabase's edge network is the boundary for that.
 */

export class UnsafeDestination extends Error {
  constructor(reason: string) {
    super(`unsafe_destination:${reason}`);
    this.name = "UnsafeDestination";
  }
}

export class ResponseTooLarge extends Error {
  constructor() {
    super("response_too_large");
    this.name = "ResponseTooLarge";
  }
}

/** A host's addresses. */
export type Resolver = (host: string) => Promise<string[]>;

export type SafeFetchOptions = {
  fetch?: typeof fetch;
  resolve?: Resolver;
  maxRedirects?: number;
  maxBytes?: number;
  timeoutMs?: number;
  /** A further check on every hop after the first (a redirect target). */
  allowHop?: (url: URL) => boolean;
  /** Also fetch plain http (link previews read public pages and send nothing secret). Default: https only. */
  allowHttp?: boolean;
  /** Past maxBytes, keep the first maxBytes instead of throwing (a page's head is at its start). */
  truncate?: boolean;
};

/**
 * An error's message when it is a fixed code (`ics_fetch_failed:404`), else
 * `fallback`. What gets logged or stored about a person-supplied URL is only
 * ever a code: a transport error's message can carry the URL (an ICS feed's
 * address is its secret) or a header.
 */
export function safeErrorCode(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : "";
  return /^[a-z0-9_]+(:[a-z0-9_.-]+)*$/.test(message) ? message : fallback;
}

export type SafeResponse = { status: number; headers: Headers; text: string; url: URL };
export type SafeBytesResponse = { status: number; headers: Headers; bytes: Uint8Array; url: URL };

const MAX_REDIRECTS = 3;
const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

function ipv4Parts(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : Number.NaN));
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null;
}

function privateIpv4([a, b]: number[]): boolean {
  return (
    a === 0 || // "this network", 0.0.0.0
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, the metadata address
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) || // IETF protocol assignments
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast, reserved, broadcast
  );
}

/** The 8 groups of an IPv6 address; null when it isn't one. */
function ipv6Groups(ip: string): number[] | null {
  let text = ip;
  const tail: number[] = [];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const parts = ipv4Parts(v4[1]);
    if (!parts) return null;
    tail.push((parts[0] << 8) | parts[1], (parts[2] << 8) | parts[3]);
    text = text.slice(0, -v4[1].length);
    if (text.endsWith(":") && !text.endsWith("::")) text = text.slice(0, -1);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const read = (s: string) => (s ? s.split(":") : []).map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : Number.NaN));
  const head = read(halves[0]);
  const rest = halves.length === 2 ? read(halves[1]) : [];
  const fill = 8 - head.length - rest.length - tail.length;
  if (halves.length === 1 && fill !== 0) return null;
  if (fill < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill(0), ...rest, ...tail];
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

function privateIpv6(g: number[]): boolean {
  const embedded = () => [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff];
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return privateIpv4(embedded()); // ::ffff:a.b.c.d
  if (g.slice(0, 6).every((x) => x === 0)) return privateIpv4(embedded()); // ::a.b.c.d (deprecated)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return privateIpv4(embedded()); // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique-local fc00::/7
  if ((g[0] & 0xffc0) === 0xfec0) return true; // site-local fec0::/10 (deprecated)
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // local-use NAT64 64:ff9b:1::/48
  if (g[0] === 0x2002) return privateIpv4([g[1] >> 8, g[1] & 0xff, g[2] >> 8, g[2] & 0xff]); // 6to4
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

/** Whether an address must never be fetched; anything it can't read counts as private. */
export function isPrivateAddress(raw: string): boolean {
  const ip = raw.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const v4 = ipv4Parts(ip);
  if (v4) return privateIpv4(v4);
  const v6 = ip.includes(":") ? ipv6Groups(ip) : null;
  return v6 ? privateIpv6(v6) : true;
}

function isIpLiteral(host: string): boolean {
  return ipv4Parts(host) !== null || host.startsWith("[") || host.includes(":");
}

/** Deno's resolver: every A and AAAA record. Throws when the name has none. */
export const denoResolve: Resolver = async (host) => {
  const dns = (globalThis as { Deno?: { resolveDns(h: string, t: string): Promise<string[]> } }).Deno;
  if (!dns) throw new Error("no_resolver");
  const read = (type: string) => dns.resolveDns(host, type).catch(() => [] as string[]);
  const [a, aaaa] = await Promise.all([read("A"), read("AAAA")]);
  return [...a, ...aaaa];
};

/** Throws UnsafeDestination unless the URL is https (or http, when allowed) to a host whose every address is public. */
export async function checkDestination(url: URL, resolve: Resolver, allowHttp = false): Promise<void> {
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    throw new UnsafeDestination("not_https");
  }
  if (url.username || url.password) throw new UnsafeDestination("credentials_in_url");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) throw new UnsafeDestination("local_name");
  if (isIpLiteral(host)) {
    if (isPrivateAddress(host)) throw new UnsafeDestination("private_address");
    return;
  }
  const addresses = await resolve(host).catch(() => [] as string[]);
  if (addresses.length === 0) throw new UnsafeDestination("unresolved");
  if (addresses.some(isPrivateAddress)) throw new UnsafeDestination("private_address");
}


async function readCapped(res: Response, maxBytes: number, truncate = false): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (!truncate && Number.isFinite(declared) && declared > maxBytes) throw new ResponseTooLarge();
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.byteLength > maxBytes) {
      await reader.cancel().catch(() => {});
      if (!truncate) throw new ResponseTooLarge();
      chunks.push(value.subarray(0, maxBytes - total));
      total = maxBytes;
      break;
    }
    total += value.byteLength;
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all;
}

function nextHop(from: URL, location: string | null, opts: SafeFetchOptions): URL {
  if (!location) throw new Error("redirect_without_location");
  let target: URL;
  try {
    target = new URL(location, from);
  } catch {
    throw new Error("bad_redirect");
  }
  if (opts.allowHop && !opts.allowHop(target)) throw new Error("redirect_refused");
  return target;
}

type SafeInit = { method?: string; headers?: HeadersInit; body?: string; signal?: AbortSignal };

/** fetch() for a person-supplied URL; see the file comment. Throws on any refusal. */
export async function safeFetch(
  input: string | URL,
  init: SafeInit,
  opts: SafeFetchOptions = {},
): Promise<SafeResponse> {
  const { bytes, ...rest } = await safeFetchBytes(input, init, opts);
  return { ...rest, text: new TextDecoder().decode(bytes) };
}

/** safeFetch, with the answer's bytes (an image, or a page in another charset). */
export async function safeFetchBytes(
  input: string | URL,
  init: SafeInit,
  opts: SafeFetchOptions = {},
): Promise<SafeBytesResponse> {
  const doFetch = opts.fetch ?? fetch;
  const resolve = opts.resolve ?? denoResolve;
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("bad_url");
  }
  let request = { method: init.method ?? "GET", body: init.body };
  for (let hop = 0; ; hop++) {
    await checkDestination(url, resolve, opts.allowHttp);
    // A transport error's message names the URL: only a fixed code leaves here.
    const res = await doFetch(url.href, { ...request, headers: init.headers, redirect: "manual", signal }).catch(
      () => {
        throw new Error(signal.aborted ? "fetch_timeout" : "fetch_failed");
      },
    );
    if (!isRedirect(res.status)) {
      const bytes = await readCapped(res, opts.maxBytes ?? MAX_BYTES, opts.truncate).catch((err: unknown) => {
        if (err instanceof ResponseTooLarge) throw err;
        throw new Error(signal.aborted ? "fetch_timeout" : "fetch_failed");
      });
      return { status: res.status, headers: res.headers, bytes, url };
    }
    await res.body?.cancel().catch(() => {});
    if (hop >= (opts.maxRedirects ?? MAX_REDIRECTS)) throw new Error("too_many_redirects");
    url = nextHop(url, res.headers.get("location"), opts);
    // A 303 says "GET the other place".
    if (res.status === 303) request = { method: "GET", body: undefined };
  }
}


function isRedirect(status: number): boolean {
  return status >= 300 && status < 400 && status !== 304;
}

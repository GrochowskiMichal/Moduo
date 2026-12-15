// The link-preview function's URL guard (CF-7): which links it will read at
// all, how one is keyed in the cache, and, through _shared/safe-fetch.ts with a
// fake resolver, that no read reaches a private or loopback address, directly
// or by a redirect.

import { describe, expect, it } from "@rstest/core";

import { safeFetch, UnsafeDestination } from "../_shared/safe-fetch.ts";
import { FETCH_OPTIONS, hopAllowed, normalizeUrl, previewTarget, urlHash } from "./url.ts";

describe("previewTarget", () => {
  it.each([
    "https://acmecorp.com/brand",
    "http://example.org/a?b=1",
    "https://www.figma.com/design/AbC123/Northwind-hero-v3",
    "https://example.com:443/x",
    "http://example.com:80/x",
  ])("reads %s", (raw) => {
    expect(previewTarget(raw)).not.toBeNull();
  });

  it.each([
    ["ftp://example.com/file", "another scheme"],
    ["javascript:alert(1)", "script"],
    ["data:text/html,hi", "data"],
    ["file:///etc/passwd", "file"],
    ["https://user:pass@example.com/", "credentials"],
    ["https://example.com:8080/", "another port"],
    ["https://localhost/", "localhost"],
    ["https://app.localhost/", "a .localhost name"],
    ["https://127.0.0.1/", "an IPv4 literal"],
    ["https://[::1]/", "an IPv6 literal"],
    ["https://2130706433/", "a numeric host (127.0.0.1)"],
    ["https://0x7f.1/", "a hex host"],
    ["https://intranet/", "a single-label name"],
    ["https://app.moduo.app/tasks/123", "Moduo itself (RF-1 draws those)"],
    ["https://moduo.app/docs", "Moduo's site"],
    ["not a url", "garbage"],
    [`https://example.com/${"a".repeat(2100)}`, "too long"],
  ])("refuses %s (%s)", (raw) => {
    expect(previewTarget(raw)).toBeNull();
  });
});

describe("normalizeUrl", () => {
  it("drops the fragment, tracking parameters and a default port, and lower-cases the host", () => {
    expect(
      normalizeUrl(new URL("HTTPS://Example.COM:443/Path?utm_source=x&id=7&fbclid=abc&gclid=1#top")),
    ).toBe("https://example.com/Path?id=7");
  });

  it("keeps the path's case and the other parameters in order", () => {
    expect(normalizeUrl(new URL("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42"))).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42",
    );
  });

  it("keys the cache by a SHA-256 of the normalized URL, never the URL itself", async () => {
    const a = await urlHash(normalizeUrl(new URL("https://example.com/a#x")));
    const b = await urlHash(normalizeUrl(new URL("https://EXAMPLE.com/a?utm_medium=y")));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toContain("example");
  });
});

describe("hopAllowed (every redirect)", () => {
  it("lets an http page move to https", () => {
    expect(hopAllowed(new URL("https://example.com/x"))).toBe(true);
  });
  it.each([
    "https://example.com:22/",
    "https://u:p@example.com/",
    "ftp://example.com/",
    "https://localhost/",
  ])("refuses %s", (raw) => {
    expect(hopAllowed(new URL(raw))).toBe(false);
  });
});

describe("no read reaches a private address", () => {
  const resolver = (table: Record<string, string[]>) => async (host: string) => table[host] ?? [];
  const page = (status: number, headers: Record<string, string> = {}) =>
    new Response(status >= 300 && status < 400 ? null : "<html></html>", { status, headers });

  async function attempt(start: string, table: Record<string, string[]>, answer: (url: string) => Response) {
    const reached: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      reached.push(String(input));
      return answer(String(input));
    }) as typeof fetch;
    const outcome = await safeFetch(start, {}, { ...FETCH_OPTIONS, fetch: fetchImpl, resolve: resolver(table) }).then(
      () => "fetched",
      (e: unknown) => (e instanceof Error ? e.message : "error"),
    );
    return { outcome, reached };
  }

  it.each([
    ["10.0.0.5", "private"],
    ["127.0.0.1", "loopback"],
    ["169.254.169.254", "the metadata address"],
    ["100.64.1.1", "CGNAT"],
    ["::1", "IPv6 loopback"],
    ["fd00::1", "unique-local"],
    ["::ffff:127.0.0.1", "IPv4-mapped loopback"],
    ["fec0::1", "site-local"],
    ["2002:7f00:1::", "6to4 of a loopback"],
    ["64:ff9b:1::a00:1", "local-use NAT64"],
  ])("refuses a name that resolves to %s (%s)", async (address) => {
    const { outcome, reached } = await attempt("https://sneaky.example/", { "sneaky.example": [address] }, () => page(200));
    expect(outcome).toBe(new UnsafeDestination("private_address").message);
    expect(reached).toEqual([]);
  });

  it("refuses a name with one public and one private address", async () => {
    const { outcome } = await attempt(
      "https://mixed.example/",
      { "mixed.example": ["93.184.216.34", "192.168.1.1"] },
      () => page(200),
    );
    expect(outcome).toBe("unsafe_destination:private_address");
  });

  it("refuses a redirect into a private address", async () => {
    const { outcome, reached } = await attempt(
      "https://public.example/",
      { "public.example": ["93.184.216.34"], "inside.example": ["10.1.2.3"] },
      (url) => (new URL(url).hostname === "public.example" ? page(302, { location: "https://inside.example/admin" }) : page(200)),
    );
    expect(outcome).toBe("unsafe_destination:private_address");
    expect(reached).toEqual(["https://public.example/"]);
  });

  it("refuses a redirect to a loopback literal or another port", async () => {
    const literal = await attempt("https://public.example/", { "public.example": ["93.184.216.34"] }, (url) =>
      new URL(url).hostname === "public.example" ? page(301, { location: "http://127.0.0.1/" }) : page(200),
    );
    expect(literal.outcome).toBe("redirect_refused");
    const port = await attempt("https://public.example/", { "public.example": ["93.184.216.34"] }, (url) =>
      new URL(url).hostname === "public.example" ? page(301, { location: "https://public.example:6379/" }) : page(200),
    );
    expect(port.outcome).toBe("redirect_refused");
  });

  it("follows at most three redirects", async () => {
    let n = 0;
    const { outcome } = await attempt("https://loop.example/0", { "loop.example": ["93.184.216.34"] }, () =>
      page(302, { location: `https://loop.example/${++n}` }),
    );
    expect(outcome).toBe("too_many_redirects");
  });

  it("reads an http page on a public address", async () => {
    const { outcome } = await attempt("http://plain.example/", { "plain.example": ["93.184.216.34"] }, () => page(200));
    expect(outcome).toBe("fetched");
  });
});

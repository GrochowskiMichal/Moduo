// Server fetches of host-supplied URLs (CalDAV servers, ICS feeds) never reach
// a private destination (booking-live-availability): every hop's host is
// resolved and refused when any address is loopback, private, link-local,
// CGNAT, unique-local, the metadata address or an IPv4-mapped form of one;
// redirects are followed by hand (at most 3) and re-checked; the answer is
// capped in size and time.

import { describe, expect, it } from "@rstest/core";

import { isPrivateAddress, ResponseTooLarge, safeFetch, UnsafeDestination } from "./safe-fetch.ts";

type Call = { url: string; method: string };

function world(
  dns: Record<string, string[]>,
  answer: (url: string, calls: Call[]) => Response | Promise<Response>,
) {
  const calls: Call[] = [];
  const resolved: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, method: init?.method ?? "GET" });
    if (init?.redirect !== "manual") throw new Error("redirects must be manual");
    return answer(url, calls);
  }) as typeof fetch;
  const resolve = async (host: string) => {
    resolved.push(host);
    const ips = dns[host];
    if (!ips) throw new Error(`no such host ${host}`);
    return ips;
  };
  return { calls, resolved, opts: { fetch: fetchImpl, resolve } };
}

const ok = (body = "BEGIN:VCALENDAR") => new Response(body, { status: 200 });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

describe("isPrivateAddress", () => {
  it.each([
    ["127.0.0.1", "loopback"],
    ["127.8.9.10", "loopback"],
    ["10.1.2.3", "private"],
    ["172.16.0.1", "private"],
    ["172.31.255.255", "private"],
    ["192.168.0.1", "private"],
    ["169.254.169.254", "metadata"],
    ["169.254.1.1", "link-local"],
    ["100.64.0.1", "CGNAT"],
    ["100.127.255.254", "CGNAT"],
    ["0.0.0.0", "unspecified"],
    ["255.255.255.255", "broadcast"],
    ["224.0.0.1", "multicast"],
    ["::1", "IPv6 loopback"],
    ["::", "IPv6 unspecified"],
    ["fe80::1", "IPv6 link-local"],
    ["fc00::1", "unique-local"],
    ["fd12:3456::1", "unique-local"],
    ["::ffff:127.0.0.1", "IPv4-mapped loopback"],
    ["::ffff:7f00:1", "IPv4-mapped loopback, hex"],
    ["::ffff:a9fe:a9fe", "IPv4-mapped metadata"],
    ["64:ff9b::a00:1", "NAT64 of a private address"],
    ["[::1]", "bracketed"],
  ])("refuses %s (%s)", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])(
    "lets %s through",
    (ip) => {
      expect(isPrivateAddress(ip)).toBe(false);
    },
  );

  it("refuses what it can't read", () => {
    expect(isPrivateAddress("not-an-ip")).toBe(true);
  });
});

describe("safeFetch", () => {
  it("fetches a public https host", async () => {
    const w = world({ "dav.example.com": ["93.184.216.34"] }, () => ok());
    const res = await safeFetch("https://dav.example.com/c/", {}, w.opts);
    expect(res.status).toBe(200);
    expect(res.text).toBe("BEGIN:VCALENDAR");
  });

  it("refuses a hostname that resolves to 127.0.0.1, before any request", async () => {
    const w = world({ "evil.example.com": ["127.0.0.1"] }, () => ok());
    await expect(safeFetch("https://evil.example.com/feed.ics", {}, w.opts)).rejects.toBeInstanceOf(UnsafeDestination);
    expect(w.calls).toHaveLength(0);
  });

  it("refuses a hostname when any of its addresses is private", async () => {
    const w = world({ "mixed.example.com": ["93.184.216.34", "10.0.0.5"] }, () => ok());
    await expect(safeFetch("https://mixed.example.com/", {}, w.opts)).rejects.toBeInstanceOf(UnsafeDestination);
    expect(w.calls).toHaveLength(0);
  });

  it("refuses a private address literal, IPv4 or IPv6", async () => {
    const w = world({}, () => ok());
    for (const url of ["https://169.254.169.254/latest/meta-data", "https://[::ffff:127.0.0.1]/", "https://[fd00::1]/"]) {
      await expect(safeFetch(url, {}, w.opts)).rejects.toBeInstanceOf(UnsafeDestination);
    }
    expect(w.calls).toHaveLength(0);
  });

  it("refuses plain http, and a host it can't resolve", async () => {
    const w = world({ "dav.example.com": ["93.184.216.34"] }, () => ok());
    await expect(safeFetch("http://dav.example.com/", {}, w.opts)).rejects.toBeInstanceOf(UnsafeDestination);
    await expect(safeFetch("https://nowhere.example.com/", {}, w.opts)).rejects.toThrow();
    expect(w.calls).toHaveLength(0);
  });

  it("re-checks a redirect and refuses one to a private address", async () => {
    const w = world(
      { "feeds.example.com": ["93.184.216.34"], "internal.example.com": ["10.0.0.5"] },
      (url) => (new URL(url).hostname === "feeds.example.com" ? redirect("https://internal.example.com/admin") : ok()),
    );
    await expect(safeFetch("https://feeds.example.com/a.ics", {}, w.opts)).rejects.toBeInstanceOf(UnsafeDestination);
    expect(w.calls.map((c) => c.url)).toEqual(["https://feeds.example.com/a.ics"]);
  });

  it("refuses a redirect to a private address literal", async () => {
    const w = world({ "feeds.example.com": ["93.184.216.34"] }, () => redirect("https://127.0.0.1/"));
    await expect(safeFetch("https://feeds.example.com/a.ics", {}, w.opts)).rejects.toBeInstanceOf(UnsafeDestination);
    expect(w.calls).toHaveLength(1);
  });

  it("follows at most 3 redirects", async () => {
    const hops = (n: number) =>
      world({ "a.example.com": ["93.184.216.34"] }, (_url, calls) =>
        calls.length <= n ? redirect(`https://a.example.com/${calls.length}`) : ok(),
      );
    const three = hops(3);
    expect((await safeFetch("https://a.example.com/0", {}, three.opts)).url.href).toBe("https://a.example.com/3");
    const four = hops(4);
    await expect(safeFetch("https://a.example.com/0", {}, four.opts)).rejects.toThrow(/redirect/);
    expect(four.calls).toHaveLength(4);
  });

  it("lets the caller refuse a hop (a password stays on its server)", async () => {
    const w = world({ "dav.example.com": ["93.184.216.34"], "other.example.net": ["93.184.216.35"] }, () =>
      redirect("https://other.example.net/steal"),
    );
    const allowHop = (url: URL) => url.hostname === "dav.example.com";
    await expect(safeFetch("https://dav.example.com/", {}, { ...w.opts, allowHop })).rejects.toThrow(/redirect/);
    expect(w.calls).toHaveLength(1);
  });

  it("caps the answer's size", async () => {
    const w = world({ "big.example.com": ["93.184.216.34"] }, () => ok("x".repeat(2048)));
    await expect(safeFetch("https://big.example.com/", {}, { ...w.opts, maxBytes: 1024 })).rejects.toBeInstanceOf(
      ResponseTooLarge,
    );
  });

  it("never puts the URL in a failure: a transport error, an unresolvable host, a bad redirect", async () => {
    const secret = "https://feeds.example.com/private/s3cr3t-token.ics";
    const boom = (async () => {
      throw new TypeError(`error sending request for url (${secret})`);
    }) as typeof fetch;
    const leaks = (err: unknown) => /s3cr3t|feeds\.example|private/.test(String((err as Error)?.message ?? err));
    const w = world({ "feeds.example.com": ["93.184.216.34"] }, () => redirect("https://[not a url"));
    const errors = await Promise.all([
      safeFetch(secret, {}, { ...w.opts, fetch: boom }).catch((e: unknown) => e),
      safeFetch("https://nowhere-s3cr3t.example.com/", {}, w.opts).catch((e: unknown) => e),
      safeFetch(secret, {}, w.opts).catch((e: unknown) => e),
      safeFetch("not a url s3cr3t", {}, w.opts).catch((e: unknown) => e),
    ]);
    for (const err of errors) {
      expect(err).toBeInstanceOf(Error);
      expect(leaks(err)).toBe(false);
    }
  });

  it("gives up past its time limit", async () => {
    const w = world({ "slow.example.com": ["93.184.216.34"] }, () => ok());
    const hang = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })) as typeof fetch;
    const started = Date.now();
    await expect(safeFetch("https://slow.example.com/", {}, { ...w.opts, fetch: hang, timeoutMs: 50 })).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

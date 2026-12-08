// ICS subscriptions read by the server (booking-live-availability): Mike's
// call that calendars are fully synced and credentials may live on the server
// covers ICS too. The host gives the server a feed's address once (opt-in, when
// a link counts it); it is matched to its calendar by the desktop's feed id,
// fetched through safeFetch, and read by the app's own ICS mapper.

import { describe, expect, it } from "@rstest/core";

import { icsBusy, icsFeedKey, icsResources, normalizeIcsUrl } from "./ics-feed.ts";

const PUBLIC = async () => ["93.184.216.34"];
const RANGE = { timeMin: "2030-03-04T00:00:00.000Z", timeMax: "2030-03-18T00:00:00.000Z" };

const FEED = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//t//EN",
  "BEGIN:VEVENT",
  "UID:w1",
  "DTSTAMP:20300101T000000Z",
  "DTSTART:20300305T090000Z",
  "DTEND:20300305T100000Z",
  "RRULE:FREQ=WEEKLY;COUNT=3",
  "SUMMARY:Weekly",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:f1",
  "DTSTAMP:20300101T000000Z",
  "DTSTART:20300306T090000",
  "DTEND:20300306T100000",
  "SUMMARY:Floating",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:c1",
  "DTSTAMP:20300101T000000Z",
  "DTSTART:20300307T090000Z",
  "DTEND:20300307T100000Z",
  "STATUS:CANCELLED",
  "SUMMARY:Off",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

function feedServer(body: string, status = 200) {
  const seen: { url: string; method: string; auth: string | null }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({
      url: String(input instanceof Request ? input.url : input),
      method: init?.method ?? "GET",
      auth: new Headers(init?.headers).get("authorization"),
    });
    return new Response(body, { status });
  }) as typeof fetch;
  return { seen, opts: { fetch: fetchImpl, resolve: PUBLIC } };
}

describe("the feed's address", () => {
  it("normalizes as the desktop does: webcal is https, a bare host gets https, http is refused", () => {
    expect(normalizeIcsUrl(" webcal://example.com/team.ics ")).toBe("https://example.com/team.ics");
    expect(normalizeIcsUrl("example.com/team.ics")).toBe("https://example.com/team.ics");
    expect(normalizeIcsUrl("http://example.com/team.ics")).toBeNull();
    expect(normalizeIcsUrl("")).toBeNull();
  });

  it("keys a feed as the desktop's calendar row does (caldav.rs ics_feed_key)", async () => {
    expect(await icsFeedKey("https://example.com/team.ics")).toBe("Uppa9axJuVpogbYM");
  });
});

describe("icsResources", () => {
  it("GETs the whole feed, with no credentials of ours", async () => {
    const server = feedServer(FEED);
    const out = await icsResources("https://example.com/team.ics", server.opts);
    expect(out).toEqual([{ ics: FEED }]);
    expect(server.seen).toEqual([{ url: "https://example.com/team.ics", method: "GET", auth: null }]);
  });

  it("throws on a refused fetch, never an empty feed", async () => {
    await expect(icsResources("https://example.com/team.ics", feedServer("nope", 404).opts)).rejects.toThrow();
  });

  it("fails with a fixed code that holds no part of the address", async () => {
    const url = "https://example.com/private/s3cr3t-token.ics";
    const leaks = (err: unknown) => /s3cr3t|example\.com|private/.test(String((err as Error)?.message));
    const transport = (async () => {
      throw new TypeError(`error sending request for url (${url})`);
    }) as typeof fetch;
    const failed = await icsResources(url, { fetch: transport, resolve: PUBLIC }).catch((e: unknown) => e);
    expect((failed as Error).message).toBe("ics_unreachable");
    const status = await icsResources(url, feedServer("nope", 500).opts).catch((e: unknown) => e);
    expect((status as Error).message).toBe("ics_fetch_failed:500");
    const unsafe = await icsResources(url, { ...feedServer(FEED).opts, resolve: async () => ["10.0.0.1"] }).catch(
      (e: unknown) => e,
    );
    expect((unsafe as Error).message).toBe("ics_unsafe_destination");
    for (const err of [failed, status, unsafe]) expect(leaks(err)).toBe(false);
  });

  it("refuses a feed whose host resolves to a private address", async () => {
    const server = feedServer(FEED);
    await expect(
      icsResources("https://evil.example.com/a.ics", { ...server.opts, resolve: async () => ["127.0.0.1"] }),
    ).rejects.toThrow();
    expect(server.seen).toHaveLength(0);
  });
});

describe("icsBusy", () => {
  it("expands repeats, reads floating times in the host's zone, and skips cancelled events", async () => {
    const busy = await icsBusy("https://example.com/team.ics", { ...RANGE, zone: "America/Los_Angeles" }, feedServer(FEED).opts);
    expect(busy.map((b) => [b.start, b.end]).sort()).toEqual([
      ["2030-03-05T09:00:00.000Z", "2030-03-05T10:00:00.000Z"],
      ["2030-03-06T17:00:00.000Z", "2030-03-06T18:00:00.000Z"],
      ["2030-03-12T09:00:00.000Z", "2030-03-12T10:00:00.000Z"],
    ]);
  });

  it("throws on a body that isn't a calendar (a portal page), never all free", async () => {
    await expect(
      icsBusy("https://example.com/team.ics", { ...RANGE, zone: "UTC" }, feedServer("<html>portal</html>").opts),
    ).rejects.toThrow();
  });
});

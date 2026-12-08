// CalDAV for always-fresh availability (booking-live-availability): the host
// opts a CalDAV calendar in by giving its password once; the server keeps it
// encrypted (user_integrations, provider caldav, the Microsoft token's scheme)
// and reads the calendar itself: a calendar-query REPORT over the window, the
// resources mapped by the app's own ICS mapper. These tests run it against a
// fake CalDAV server.

import { describe, expect, it } from "@rstest/core";

import {
  CaldavAuthFailed,
  caldavBusy,
  caldavCredentialKey,
  caldavResources,
  calendarBoundToServer,
  parseCalendarData,
  readCaldavDescriptor,
  secureCaldavUrl,
} from "./caldav.ts";

const PUBLIC = async () => ["93.184.216.34"];

const DESC = {
  serverUrl: "https://dav.example.com/",
  username: "robin",
  calendarUrl: "https://dav.example.com/calendars/robin/work/",
};
const RANGE = { timeMin: "2030-03-04T00:00:00.000Z", timeMax: "2030-03-18T00:00:00.000Z" };

function vcal(...events: string[]): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", ...events, "END:VCALENDAR"].join("\r\n");
}

const WEEKLY = [
  "BEGIN:VEVENT",
  "UID:weekly-1",
  "DTSTAMP:20300101T000000Z",
  "DTSTART:20300305T090000Z",
  "DTEND:20300305T100000Z",
  "RRULE:FREQ=WEEKLY;COUNT=3",
  "SUMMARY:Weekly",
  "END:VEVENT",
].join("\r\n");
const ALL_DAY = [
  "BEGIN:VEVENT",
  "UID:day-1",
  "DTSTAMP:20300101T000000Z",
  "DTSTART;VALUE=DATE:20300307",
  "DTEND;VALUE=DATE:20300308",
  "SUMMARY:Offsite",
  "END:VEVENT",
].join("\r\n");
const CANCELLED = [
  "BEGIN:VEVENT",
  "UID:gone-1",
  "DTSTAMP:20300101T000000Z",
  "DTSTART:20300306T120000Z",
  "DTEND:20300306T130000Z",
  "STATUS:CANCELLED",
  "SUMMARY:Called off",
  "END:VEVENT",
].join("\r\n");

function multistatus(resources: { href: string; ics: string }[]): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav">${resources
    .map(
      (r) => `<d:response><d:href>${r.href}</d:href><d:propstat><d:prop><d:getetag>"1"</d:getetag><cal:calendar-data>${esc(r.ics)}</cal:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`,
    )
    .join("")}</d:multistatus>`;
}

type Seen = { method: string; url: string; depth: string | null; auth: string | null; body: string };

/** A fake CalDAV server: answers a calendar-query REPORT on the calendar with its resources. */
function fakeServer(opts: { password?: string; resources?: { href: string; ics: string }[]; status?: number; body?: string; redirect?: string } = {}) {
  const seen: Seen[] = [];
  const handler = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    seen.push({
      method: init?.method ?? "GET",
      url,
      depth: headers.get("depth"),
      auth: headers.get("authorization"),
      body: String(init?.body ?? ""),
    });
    if (opts.redirect && seen.length === 1) return new Response(null, { status: 301, headers: { location: opts.redirect } });
    const expected = `Basic ${btoa(`robin:${opts.password ?? "s3cret"}`)}`;
    if (headers.get("authorization") !== expected) return new Response("no", { status: 401 });
    if (opts.status) return new Response(opts.body ?? "", { status: opts.status });
    if ((init?.method ?? "GET") !== "REPORT") return new Response("", { status: 405 });
    return new Response(multistatus(opts.resources ?? []), { status: 207, headers: { "content-type": "application/xml" } });
  };
  return { fetch: handler as typeof fetch, seen };
}

describe("the CalDAV descriptor and its guards", () => {
  it("reads a CalDAV calendar row's descriptor, nothing else", () => {
    expect(readCaldavDescriptor(JSON.stringify({ kind: "caldav", ...DESC, calendarName: "Work" }))).toEqual(DESC);
    expect(readCaldavDescriptor(JSON.stringify({ kind: "ics" }))).toBeNull();
    expect(readCaldavDescriptor("not json")).toBeNull();
    expect(readCaldavDescriptor(null)).toBeNull();
  });

  it("keys one stored password per server and username", () => {
    expect(caldavCredentialKey("https://DAV.example.com/", "robin")).toBe(caldavCredentialKey("https://dav.example.com/", "robin"));
    expect(caldavCredentialKey("https://dav.example.com/", "robin")).not.toBe(caldavCredentialKey("https://dav.example.com/", "kim"));
  });

  it("sends a password over https only, never to a private or local address", () => {
    expect(secureCaldavUrl("https://dav.example.com/cal/")?.host).toBe("dav.example.com");
    for (const bad of [
      "http://dav.example.com/",
      "https://localhost/",
      "https://127.0.0.1/",
      "https://10.0.0.7/",
      "https://192.168.1.4/",
      "https://172.20.0.1/",
      "https://169.254.169.254/",
      "https://[::1]/",
      "https://nas.local/",
      "ftp://dav.example.com/",
      "nonsense",
    ]) {
      expect(secureCaldavUrl(bad)).toBeNull();
    }
  });

  it("binds a calendar to its server: the same host, or iCloud's partitions", () => {
    const u = (s: string) => new URL(s);
    expect(calendarBoundToServer(u("https://dav.example.com/"), u("https://dav.example.com/c/"))).toBe(true);
    expect(calendarBoundToServer(u("https://caldav.icloud.com/"), u("https://p42-caldav.icloud.com/1/calendars/home/"))).toBe(true);
    expect(calendarBoundToServer(u("https://dav.example.com/"), u("https://evil.example.net/c/"))).toBe(false);
    expect(calendarBoundToServer(u("https://dav.example.com/"), u("https://other.example.com/c/"))).toBe(false);
    expect(calendarBoundToServer(u("https://dav.example.com/"), u("https://dav.example.com:8443/c/"))).toBe(false);
  });
});

describe("caldavResources · a calendar-query REPORT against the server", () => {
  it("asks for the window's VEVENTs with Basic auth and tags each resource with the calendar", async () => {
    const server = fakeServer({ resources: [{ href: "/calendars/robin/work/w1.ics", ics: vcal(WEEKLY) }] });
    const out = await caldavResources(DESC, "s3cret", RANGE, { fetch: server.fetch, resolve: PUBLIC });
    expect(server.seen).toHaveLength(1);
    expect(server.seen[0]).toMatchObject({ method: "REPORT", url: DESC.calendarUrl, depth: "1" });
    expect(server.seen[0].body).toContain('<c:time-range start="20300304T000000Z" end="20300318T000000Z"/>');
    expect(out).toEqual([
      { ics: vcal(WEEKLY), url: "https://dav.example.com/calendars/robin/work/w1.ics", calendarId: DESC.calendarUrl },
    ]);
  });

  it("refuses a server whose name resolves to a private address, before sending the password", async () => {
    const server = fakeServer();
    await expect(
      caldavResources(DESC, "s3cret", RANGE, { fetch: server.fetch, resolve: async () => ["127.0.0.1"] }),
    ).rejects.toThrow();
    expect(server.seen).toHaveLength(0);
  });

  it("fails with a fixed code that holds neither the URL nor the password", async () => {
    const transport = (async () => {
      throw new TypeError(`error sending request for url (${DESC.calendarUrl}) basic ${btoa("robin:s3cret")}`);
    }) as typeof fetch;
    const err = (await caldavResources(DESC, "s3cret", RANGE, { fetch: transport, resolve: PUBLIC }).catch(
      (e: unknown) => e,
    )) as Error;
    expect(err.message).toBe("caldav_unreachable");
    expect(/s3cret|dav\.example|robin/.test(err.message + String(err.stack ?? "").split("\n")[0])).toBe(false);
  });

  it("throws CaldavAuthFailed on a wrong password", async () => {
    const server = fakeServer({ password: "other" });
    const err = await caldavResources(DESC, "s3cret", RANGE, { fetch: server.fetch, resolve: PUBLIC }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CaldavAuthFailed);
  });

  it("throws on a 200 that isn't a multistatus (a maintenance page), never an empty calendar", async () => {
    const page = (async () => new Response("<html>back soon</html>", { status: 200 })) as unknown as typeof fetch;
    const server = fakeServer();
    const wrapped = (async (input: string | URL | Request, init?: RequestInit) => {
      const res = await server.fetch(input, init);
      return res.status === 207 ? page(input, init) : res;
    }) as typeof fetch;
    await expect(caldavResources(DESC, "s3cret", RANGE, { fetch: wrapped, resolve: PUBLIC })).rejects.toThrow();
    await expect(caldavBusy(DESC, "s3cret", { ...RANGE, zone: "UTC" }, { fetch: wrapped, resolve: PUBLIC })).rejects.toThrow();
  });

  it("throws on a server error, never an empty calendar", async () => {
    const server = fakeServer({ status: 500 });
    await expect(caldavResources(DESC, "s3cret", RANGE, { fetch: server.fetch, resolve: PUBLIC })).rejects.toThrow();
  });

  it("refuses a calendar off its server's domain before sending the password", async () => {
    const server = fakeServer();
    const stray = { ...DESC, calendarUrl: "https://evil.example.net/c/" };
    await expect(caldavResources(stray, "s3cret", RANGE, { fetch: server.fetch, resolve: PUBLIC })).rejects.toThrow();
    expect(server.seen).toHaveLength(0);
  });

  it("never follows a redirect off the server's domain with the password", async () => {
    const server = fakeServer({ redirect: "https://evil.example.net/steal" });
    await expect(caldavResources(DESC, "s3cret", RANGE, { fetch: server.fetch, resolve: PUBLIC })).rejects.toThrow();
    expect(server.seen.filter((s) => new URL(s.url).hostname === "evil.example.net")).toHaveLength(0);
  });
});

describe("caldavBusy · the live busy read", () => {
  it("expands repeats, skips cancelled events, and puts an all-day event on the host's day", async () => {
    const server = fakeServer({
      resources: [
        { href: "/calendars/robin/work/w1.ics", ics: vcal(WEEKLY) },
        { href: "/calendars/robin/work/d1.ics", ics: vcal(ALL_DAY) },
        { href: "/calendars/robin/work/g1.ics", ics: vcal(CANCELLED) },
      ],
    });
    const busy = await caldavBusy(DESC, "s3cret", { ...RANGE, zone: "Europe/Warsaw" }, { fetch: server.fetch, resolve: PUBLIC });
    expect(busy.map((b) => [b.start, b.end]).sort()).toEqual([
      ["2030-03-05T09:00:00.000Z", "2030-03-05T10:00:00.000Z"],
      ["2030-03-06T23:00:00.000Z", "2030-03-07T23:00:00.000Z"],
      ["2030-03-12T09:00:00.000Z", "2030-03-12T10:00:00.000Z"],
    ]);
  });

  it("reads a floating time (no zone) as the host's wall clock", async () => {
    const floating = [
      "BEGIN:VEVENT",
      "UID:float-1",
      "DTSTAMP:20300101T000000Z",
      "DTSTART:20300305T090000",
      "DTEND:20300305T100000",
      "SUMMARY:Floating",
      "END:VEVENT",
    ].join("\r\n");
    const server = fakeServer({ resources: [{ href: "/f.ics", ics: vcal(floating) }] });
    const busy = await caldavBusy(DESC, "s3cret", { ...RANGE, zone: "America/Los_Angeles" }, { fetch: server.fetch, resolve: PUBLIC });
    expect(busy).toEqual([{ start: "2030-03-05T17:00:00.000Z", end: "2030-03-05T18:00:00.000Z" }]);
  });

  it("throws when a resource doesn't parse: an unreadable calendar is never free", async () => {
    const server = fakeServer({ resources: [{ href: "/x.ics", ics: "<html>captive portal</html>" }] });
    await expect(caldavBusy(DESC, "s3cret", { ...RANGE, zone: "UTC" }, { fetch: server.fetch, resolve: PUBLIC })).rejects.toThrow();
  });
});

describe("parseCalendarData · reading a multistatus", () => {
  const BASE = new URL("https://dav.example.com/calendars/robin/work/");

  it("reads every response, whatever the prefixes, CDATA or entities", () => {
    const xml = `<?xml version="1.0"?>
<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:response><D:href>a.ics</D:href><D:propstat><D:prop>
    <C:calendar-data><![CDATA[BEGIN:VCALENDAR\r\nEND:VCALENDAR]]></C:calendar-data>
  </D:prop></D:propstat></D:response>
  <response xmlns="DAV:"><href>/calendars/robin/work/b%20c.ics</href><propstat><prop>
    <calendar-data xmlns="urn:ietf:params:xml:ns:caldav">BEGIN:VCALENDAR&#13;&#10;X-A:1 &amp; 2&#13;&#10;END:VCALENDAR</calendar-data>
  </prop></propstat></response>
  <D:responsedescription>done</D:responsedescription>
</D:multistatus>`;
    expect(parseCalendarData(xml, BASE)).toEqual([
      { url: "https://dav.example.com/calendars/robin/work/a.ics", ics: "BEGIN:VCALENDAR\r\nEND:VCALENDAR" },
      { url: "https://dav.example.com/calendars/robin/work/b%20c.ics", ics: "BEGIN:VCALENDAR\r\nX-A:1 & 2\r\nEND:VCALENDAR" },
    ]);
  });

  it("skips a response without calendar data or an href, and an unclosed one at the end", () => {
    const xml = `<d:multistatus xmlns:d="DAV:">
<d:response><d:href>x.ics</d:href><d:status>HTTP/1.1 404</d:status></d:response>
<d:response><d:propstat><c:calendar-data>BEGIN:VCALENDAR</c:calendar-data></d:propstat></d:response>
<d:response><d:href>y.ics</d:href><c:calendar-data>BEGIN:VCALENDAR</c:calendar-data></d:response>
<d:response><d:href>z.ics</d:href><c:calendar-data>BEGIN:VCALENDAR</c:calendar-data>`;
    expect(parseCalendarData(xml, BASE).map((r) => r.url)).toEqual(["https://dav.example.com/calendars/robin/work/y.ics"]);
  });

  it("throws past its resource cap, never a cut-off calendar", () => {
    const one = "<d:response><d:href>e.ics</d:href><c:calendar-data>BEGIN:VCALENDAR</c:calendar-data></d:response>";
    expect(parseCalendarData(`<d:multistatus>${one.repeat(5000)}</d:multistatus>`, BASE)).toHaveLength(5000);
    expect(() => parseCalendarData(`<d:multistatus>${one.repeat(5001)}</d:multistatus>`, BASE)).toThrow(
      "calendar_feed_too_large:caldav_resources",
    );
  });

  it("reads a body of unclosed openers in linear time", () => {
    const xml = `<d:multistatus>${"<d:response><d:href><c:calendar-data>".repeat(200_000)}`;
    const started = performance.now();
    expect(parseCalendarData(xml, BASE)).toEqual([]);
    const closedOnce = `<d:multistatus><d:response>${"<d:href>".repeat(200_000)}</d:response>`;
    expect(parseCalendarData(closedOnce, BASE)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

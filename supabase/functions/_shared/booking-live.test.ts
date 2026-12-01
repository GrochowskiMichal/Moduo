// Always-fresh availability (booking-live-availability): a booking page reads
// the host's calendars live at availability time, the way Calendly and Macro
// do, for every counted calendar the server can reach. Each provider read runs
// in parallel under a short timeout; a calendar a live read covered is current;
// one it didn't (a provider down, a token revoked, a timeout, CalDAV and ICS,
// whose credentials live only on a device) falls back to the mirror and the
// 45-minute freshness gate. A short per-host cache keeps page loads fast; a
// booking reads fresh.

import { describe, expect, it } from "@rstest/core";

import {
  type LiveAccount,
  type LiveBusySource,
  LiveBusyCache,
  cachedLiveRead,
  LIVE_CACHE_TTL_MS,
  LIVE_READ_TIMEOUT_MS,
  liveCacheKey,
  liveRange,
  googleLiveSource,
  microsoftLiveSource,
  caldavLiveSource,
  icsLiveSource,
  readLiveBusy,
} from "./booking-live.ts";

const RANGE = { timeMin: "2030-03-05T00:00:00.000Z", timeMax: "2030-03-12T00:00:00.000Z", zone: "Europe/Warsaw" };
const block = (start: string, end: string) => ({ start, end });

function acct(id: string, provider: string, external_id: string): LiveAccount {
  return { id, provider, external_id };
}

function source(provider: string, read: LiveBusySource["read"]): LiveBusySource {
  return { provider, read };
}

describe("readLiveBusy · every counted calendar, in parallel", () => {
  it("is 3 seconds a provider and 60 seconds of cache", () => {
    expect(LIVE_READ_TIMEOUT_MS).toBe(3000);
    expect(LIVE_CACHE_TTL_MS).toBe(60_000);
  });

  it("asks each provider for its counted calendars only, and covers what it answered", async () => {
    const asked: Record<string, string[]> = {};
    const g = source("google", async (accounts) => {
      asked.google = accounts.map((a) => a.id);
      return { covered: ["g-1"], busy: [block("2030-03-05T09:00:00Z", "2030-03-05T10:00:00Z")] };
    });
    const m = source("microsoft", async (accounts) => {
      asked.microsoft = accounts.map((a) => a.id);
      return { covered: ["m-1"], busy: [block("2030-03-06T09:00:00Z", "2030-03-06T10:00:00Z")] };
    });
    const accounts = [
      acct("g-1", "google", "google:host@example.com:host@example.com"),
      acct("g-2", "google", "google:host@example.com:other"),
      acct("m-1", "microsoft", "outlook:host@example.com"),
    ];
    const live = await readLiveBusy(accounts, new Set(["g-1", "m-1"]), [g, m], RANGE);
    expect(asked).toEqual({ google: ["g-1"], microsoft: ["m-1"] });
    expect([...live.covered].sort()).toEqual(["g-1", "m-1"]);
    expect(live.busy).toHaveLength(2);
  });

  it("runs the providers at the same time, not one after another", async () => {
    let inFlight = 0;
    let peak = 0;
    const slow = (provider: string, id: string) =>
      source(provider, async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 20));
        inFlight -= 1;
        return { covered: [id], busy: [] };
      });
    const accounts = [acct("g-1", "google", "google:a@x.com"), acct("m-1", "microsoft", "outlook:a@x.com")];
    await readLiveBusy(accounts, new Set(["g-1", "m-1"]), [slow("google", "g-1"), slow("microsoft", "m-1")], RANGE);
    expect(peak).toBe(2);
  });

  it("covers nothing of a provider that failed, and keeps the others", async () => {
    const g = source("google", async () => {
      throw new Error("google down");
    });
    const m = source("microsoft", async () => ({ covered: ["m-1"], busy: [] }));
    const accounts = [acct("g-1", "google", "google:a@x.com"), acct("m-1", "microsoft", "outlook:a@x.com")];
    const live = await readLiveBusy(accounts, new Set(["g-1", "m-1"]), [g, m], RANGE);
    expect([...live.covered]).toEqual(["m-1"]);
  });

  it("gives up on a provider past the timeout, and covers nothing of it", async () => {
    const hung = source("google", () => new Promise(() => {}));
    const started = Date.now();
    const live = await readLiveBusy([acct("g-1", "google", "google:a@x.com")], new Set(["g-1"]), [hung], RANGE, {
      timeoutMs: 30,
    });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(live.covered.size).toBe(0);
  });

  it("aborts the timed-out provider's requests", async () => {
    let aborted = false;
    const hung = source("google", (_a, _r, signal) => {
      signal.addEventListener("abort", () => {
        aborted = true;
      });
      return new Promise(() => {});
    });
    await readLiveBusy([acct("g-1", "google", "google:a@x.com")], new Set(["g-1"]), [hung], RANGE, { timeoutMs: 10 });
    expect(aborted).toBe(true);
  });

  it("never lets a provider vouch for a calendar it wasn't asked about", async () => {
    const g = source("google", async () => ({ covered: ["g-1", "m-1", "nope"], busy: [] }));
    const accounts = [acct("g-1", "google", "google:a@x.com"), acct("m-1", "microsoft", "outlook:a@x.com")];
    const live = await readLiveBusy(accounts, new Set(["g-1", "m-1"]), [g], RANGE);
    expect([...live.covered]).toEqual(["g-1"]);
  });

  it("leaves a provider with no live source to the mirror", async () => {
    const live = await readLiveBusy([acct("x-1", "exchange", "x")], new Set(["x-1"]), [], RANGE);
    expect(live.covered.size).toBe(0);
  });

  it("reads nothing when the link counts no provider calendar", async () => {
    let called = false;
    const g = source("google", async () => {
      called = true;
      return { covered: [], busy: [] };
    });
    const live = await readLiveBusy([acct("g-1", "google", "google:a@x.com")], new Set(["moduo"]), [g], RANGE);
    expect(called).toBe(false);
    expect(live).toEqual({ covered: new Set(), busy: [] });
  });
});

describe("googleLiveSource · freeBusy over every counted Google calendar", () => {
  const login = acct("g-0", "google", "google:Host@Example.com");
  const primary = acct("g-1", "google", "google:host@example.com:host@example.com");
  const team = acct("g-2", "google", "google:host@example.com:team@group.calendar.google.com");
  const second = acct("g-3", "google", "google:me@other.com:me@other.com");

  function deps(over: Partial<Parameters<typeof googleLiveSource>[0]> = {}) {
    const calls: { email: string; ids: string[] }[] = [];
    const d: Parameters<typeof googleLiveSource>[0] = {
      tokenFor: async (email) => `token-${email}`,
      listCalendars: async () => ["host@example.com", "team@group.calendar.google.com", "holidays"],
      freeBusy: async (token, ids) => {
        calls.push({ email: token.slice("token-".length), ids: [...ids].sort() });
        return new Map(ids.map((id) => [id, [block("2030-03-05T09:00:00Z", "2030-03-05T10:00:00Z")]]));
      },
      ...over,
    };
    return { d, calls };
  }

  it("reads every counted calendar of a login in one freeBusy, one call per login", async () => {
    const { d, calls } = deps();
    const out = await googleLiveSource(d).read([primary, team, second], RANGE, new AbortController().signal);
    expect(calls.sort((a, b) => a.email.localeCompare(b.email))).toEqual([
      { email: "host@example.com", ids: ["host@example.com", "team@group.calendar.google.com"] },
      { email: "me@other.com", ids: ["me@other.com"] },
    ]);
    expect(out.covered.sort()).toEqual(["g-1", "g-2", "g-3"]);
    expect(out.busy).toHaveLength(3);
  });

  it("reads a whole-login row over every calendar the login lists", async () => {
    const { d, calls } = deps();
    const out = await googleLiveSource(d).read([login], RANGE, new AbortController().signal);
    expect(calls[0].ids).toEqual(["holidays", "host@example.com", "team@group.calendar.google.com"]);
    expect(out.covered).toEqual(["g-0"]);
  });

  it("doesn't cover a calendar Google answered with an error", async () => {
    const { d } = deps({
      freeBusy: async (_t, ids) => new Map(ids.map((id) => [id, id === "team@group.calendar.google.com" ? null : []])),
    });
    const out = await googleLiveSource(d).read([primary, team], RANGE, new AbortController().signal);
    expect(out.covered).toEqual(["g-1"]);
  });

  it("doesn't cover a whole login when one of its calendars failed", async () => {
    const { d } = deps({ freeBusy: async (_t, ids) => new Map(ids.map((id) => [id, id === "holidays" ? null : []])) });
    const out = await googleLiveSource(d).read([login], RANGE, new AbortController().signal);
    expect(out.covered).toEqual([]);
  });

  it("covers nothing of a login without a usable token (none stored, or revoked)", async () => {
    const { d, calls } = deps({ tokenFor: async (email) => (email === "me@other.com" ? null : "token-host@example.com") });
    const out = await googleLiveSource(d).read([primary, second], RANGE, new AbortController().signal);
    expect(out.covered).toEqual(["g-1"]);
    expect(calls.map((c) => c.email)).toEqual(["host@example.com"]);
  });

  it("covers nothing of a whole login whose calendar list failed", async () => {
    const { d } = deps({
      listCalendars: async () => {
        throw new Error("google_calendars_failed");
      },
    });
    const out = await googleLiveSource(d).read([login, second], RANGE, new AbortController().signal);
    expect(out.covered).toEqual(["g-3"]);
  });
});

describe("microsoftLiveSource · every calendar of an Outlook login", () => {
  const outlook = acct("m-1", "microsoft", "outlook:Host@Example.com");

  it("reads each calendar of the login and covers the login when all answered", async () => {
    const read: string[] = [];
    const out = await microsoftLiveSource({
      tokenFor: async (email) => (email === "host@example.com" ? "tok" : null),
      listCalendars: async () => ["cal-a", "cal-b"],
      calendarBusy: async (_t, id) => {
        read.push(id);
        return [block("2030-03-05T09:00:00Z", "2030-03-05T10:00:00Z")];
      },
    }).read([outlook], RANGE, new AbortController().signal);
    expect(read.sort()).toEqual(["cal-a", "cal-b"]);
    expect(out.covered).toEqual(["m-1"]);
    expect(out.busy).toHaveLength(2);
  });

  it("doesn't cover the login when one calendar failed", async () => {
    const out = await microsoftLiveSource({
      tokenFor: async () => "tok",
      listCalendars: async () => ["cal-a", "cal-b"],
      calendarBusy: async (_t, id) => {
        if (id === "cal-b") throw new Error("microsoft_events_failed:503");
        return [];
      },
    }).read([outlook], RANGE, new AbortController().signal);
    expect(out.covered).toEqual([]);
  });

  it("covers nothing without a server token (a login connected only in a desktop keychain)", async () => {
    const out = await microsoftLiveSource({
      tokenFor: async () => null,
      listCalendars: async () => ["cal-a"],
      calendarBusy: async () => [],
    }).read([outlook], RANGE, new AbortController().signal);
    expect(out.covered).toEqual([]);
  });
});

describe("the per-host cache", () => {
  it("widens the range to whole hours, so loads a minute apart share a read", () => {
    const a = liveRange(new Date("2030-03-05T10:17:12Z"), new Date("2030-03-12T10:17:12Z"), "UTC");
    const b = liveRange(new Date("2030-03-05T10:48:00Z"), new Date("2030-03-12T10:48:00Z"), "UTC");
    expect(a).toEqual({ timeMin: "2030-03-05T10:00:00.000Z", timeMax: "2030-03-12T11:00:00.000Z", zone: "UTC" });
    expect(b).toEqual(a);
  });

  it("keys on the link, the host, the counted calendars and the range", () => {
    const k = liveCacheKey("link-1", "host-1", ["b", "a"], RANGE);
    expect(liveCacheKey("link-1", "host-1", ["a", "b"], RANGE)).toBe(k);
    expect(liveCacheKey("link-2", "host-1", ["a", "b"], RANGE)).not.toBe(k);
    expect(liveCacheKey("link-1", "host-2", ["a", "b"], RANGE)).not.toBe(k);
    expect(liveCacheKey("link-1", "host-1", ["a"], RANGE)).not.toBe(k);
    expect(liveCacheKey("link-1", "host-1", ["a", "b"], { ...RANGE, timeMax: "2030-03-13T00:00:00.000Z" })).not.toBe(k);
  });

  it("answers from the cache inside 60 seconds and reads again after", () => {
    let now = 1_000_000;
    const cache = new LiveBusyCache({ now: () => now });
    const value = { covered: new Set(["g-1"]), busy: [] };
    cache.set("k", value);
    now += LIVE_CACHE_TTL_MS - 1;
    expect(cache.get("k")).toBe(value);
    now += 2;
    expect(cache.get("k")).toBeUndefined();
  });

  it("serves a page load from a warm read, but a booking always reads again", async () => {
    const cache = new LiveBusyCache();
    let reads = 0;
    const read = async () => {
      reads += 1;
      return { covered: new Set([`read-${reads}`]), busy: [] };
    };
    await cachedLiveRead(cache, "k", false, read);
    const page = await cachedLiveRead(cache, "k", false, read);
    expect(reads).toBe(1);
    expect([...page.covered]).toEqual(["read-1"]);
    const booking = await cachedLiveRead(cache, "k", true, read);
    expect(reads).toBe(2);
    expect([...booking.covered]).toEqual(["read-2"]);
    expect([...(await cachedLiveRead(cache, "k", false, read)).covered]).toEqual(["read-2"]);
  });

  it("holds a bounded number of hosts, dropping the oldest", () => {
    const cache = new LiveBusyCache({ max: 2 });
    cache.set("a", { covered: new Set(), busy: [] });
    cache.set("b", { covered: new Set(), busy: [] });
    cache.set("c", { covered: new Set(), busy: [] });
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("c")).toBeDefined();
  });
});

describe("caldavLiveSource · a CalDAV calendar the host gave the server its password for", () => {
  const descriptor = JSON.stringify({
    kind: "caldav",
    serverUrl: "https://dav.example.com/",
    username: "robin",
    calendarUrl: "https://dav.example.com/calendars/robin/work/",
    calendarName: "Work",
  });
  const cal = { ...acct("c-1", "caldav", "https://dav.example.com/calendars/robin/work/"), sync_token: descriptor };
  const noDescriptor = { ...acct("c-2", "caldav", "https://dav.example.com/calendars/robin/home/"), sync_token: null };

  it("reads each calendar with its stored password and covers it", async () => {
    const asked: string[] = [];
    const out = await caldavLiveSource({
      passwordFor: async (desc) => (desc.username === "robin" ? "s3cret" : null),
      busy: async (desc, password) => {
        asked.push(`${desc.calendarUrl}|${password}`);
        return [block("2030-03-05T09:00:00Z", "2030-03-05T10:00:00Z")];
      },
    }).read([cal], RANGE, new AbortController().signal);
    expect(asked).toEqual(["https://dav.example.com/calendars/robin/work/|s3cret"]);
    expect(out.covered).toEqual(["c-1"]);
    expect(out.busy).toHaveLength(1);
  });

  it("covers nothing without a stored password: the mirror and its window decide", async () => {
    const out = await caldavLiveSource({ passwordFor: async () => null, busy: async () => [] }).read(
      [cal],
      RANGE,
      new AbortController().signal,
    );
    expect(out.covered).toEqual([]);
  });

  it("covers nothing of a calendar whose read failed, or that has no descriptor", async () => {
    const out = await caldavLiveSource({
      passwordFor: async () => "s3cret",
      busy: async () => {
        throw new Error("caldav_report_failed:503");
      },
    }).read([cal, noDescriptor], RANGE, new AbortController().signal);
    expect(out.covered).toEqual([]);
  });
});

describe("icsLiveSource · an ICS feed the host gave the server its address for", () => {
  const feed = acct("i-1", "ics", "Uppa9axJuVpogbYM");

  it("reads the stored feed and covers it", async () => {
    const out = await icsLiveSource({
      urlFor: async (account) => (account.id === "i-1" ? "https://example.com/team.ics" : null),
      busy: async () => [block("2030-03-05T09:00:00Z", "2030-03-05T10:00:00Z")],
    }).read([feed], RANGE, new AbortController().signal);
    expect(out.covered).toEqual(["i-1"]);
    expect(out.busy).toHaveLength(1);
  });

  it("covers nothing without a stored address, or when the feed failed", async () => {
    const none = await icsLiveSource({ urlFor: async () => null, busy: async () => [] }).read(
      [feed],
      RANGE,
      new AbortController().signal,
    );
    expect(none.covered).toEqual([]);
    const failed = await icsLiveSource({
      urlFor: async () => "https://example.com/team.ics",
      busy: async () => {
        throw new Error("ics_fetch_failed:500");
      },
    }).read([feed], RANGE, new AbortController().signal);
    expect(failed.covered).toEqual([]);
  });
});

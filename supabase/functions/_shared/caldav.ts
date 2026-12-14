/**
 * The server's CalDAV client (booking-live-availability). A host who counts a
 * CalDAV calendar on a booking link may give the server its password once
 * (calendar-live-web); it is kept encrypted on user_integrations (provider
 * caldav, account_key caldavCredentialKey) like a Microsoft refresh token, and
 * the desktop keychain keeps its own copy. With it, booking reads the calendar
 * live (caldavBusy) and calendar-sync mirrors it (caldavResources), both
 * through a calendar-query REPORT whose resources the app's own ICS mapper
 * reads (apps/app/src/features/calendar/ics-mirror.ts), as the desktop does.
 *
 * The password only ever goes over https to the server's own host (iCloud's
 * partitions aside), never to a private or local address, and never across a
 * redirect off that host: the calendar URL comes from a row its owner can edit
 * (the desktop's MOD-551 guard, caldav.rs calendar_bound_to_server). Every hop
 * goes through safeFetch, which resolves the host and refuses private addresses.
 */

import { mapIcsSnapshot } from "../../../apps/app/src/features/calendar/ics-mirror.ts";
import { zonedTimeToUtc } from "../../../apps/app/src/features/calendar/booking/slots.ts";
import { FeedTooLarge } from "./calendar-feed.ts";
import { type Resolver, ResponseTooLarge, type SafeResponse, safeFetch, UnsafeDestination } from "./safe-fetch.ts";

export type CaldavDescriptor = { serverUrl: string; username: string; calendarUrl: string };
export type Busy = { start: string; end: string };
type Window = { timeMin: string; timeMax: string };
type Opts = { fetch?: typeof fetch; resolve?: Resolver; signal?: AbortSignal };

/** The server refused the username and password (401/403): the host gives it again. */
export class CaldavAuthFailed extends Error {
  /** 401 says the password is wrong; a 403 may only refuse this calendar. */
  constructor(readonly status: number) {
    super("caldav_auth_failed");
    this.name = "CaldavAuthFailed";
  }
}

/** A CalDAV calendar row's descriptor (calendar_accounts.sync_token); null for anything else. */
export function readCaldavDescriptor(syncToken: unknown): CaldavDescriptor | null {
  if (typeof syncToken !== "string" || !syncToken) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(syncToken);
  } catch {
    return null;
  }
  const d = (parsed ?? {}) as Record<string, unknown>;
  if (d.kind !== "caldav") return null;
  const { serverUrl, username, calendarUrl } = d;
  if (typeof serverUrl !== "string" || typeof username !== "string" || typeof calendarUrl !== "string") return null;
  if (!serverUrl || !username || !calendarUrl) return null;
  return { serverUrl, username, calendarUrl };
}

/**
 * user_integrations.account_key for a CalDAV password: the server (scheme and
 * host lowercased, path as given, "/" when none) and the username. One password
 * serves every calendar of that server, as the desktop keychain's key does.
 * calendar__caldav_key in 20261201108000_calendar_server_sync.sql is the same.
 */
export function caldavCredentialKey(serverUrl: string, username: string): string {
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)([^?#]*)/i.exec(serverUrl.trim());
  const base = m ? m[1].toLowerCase() + (m[2] || "/") : serverUrl.trim();
  return `${base}|${username}`;
}

function privateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts;
  return (
    a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  );
}

/** An https URL the password may go to; null for http, a local name or a private address. */
export function secureCaldavUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || /\.(local|localhost|internal|lan|home\.arpa)$/.test(host)) return null;
  if (host.startsWith("[") || host.includes(":")) return null; // IPv6 literals: never needed for a CalDAV host
  if (/^\d+(\.\d+){3}$/.test(host) && privateIpv4(host)) return null;
  if (/^\d+$/.test(host)) return null;
  return url;
}

/** The calendar lives on the server's own host and port (or iCloud's partitions of it). */
export function calendarBoundToServer(server: URL, calendar: URL): boolean {
  if (server.port !== calendar.port) return false;
  const s = server.hostname.toLowerCase();
  const c = calendar.hostname.toLowerCase();
  if (s === c) return true;
  const icloud = (h: string) => h === "icloud.com" || h.endsWith(".icloud.com");
  return icloud(s) && icloud(c);
}

/** An ISO instant as CalDAV's basic UTC form (20300305T090000Z). */
export function caldavTime(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function basicAuth(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `Basic ${btoa(bin)}`;
}

/** The server and calendar URLs, checked; throws before any password leaves. */
function checkedUrls(desc: CaldavDescriptor): { server: URL; calendar: URL } {
  const server = secureCaldavUrl(desc.serverUrl);
  const calendar = secureCaldavUrl(desc.calendarUrl);
  if (!server || !calendar) throw new Error("caldav_insecure_url");
  if (!calendarBoundToServer(server, calendar)) throw new Error("caldav_calendar_host_mismatch");
  return { server, calendar };
}

/**
 * One DAV request through safeFetch (every hop's host resolved and refused when
 * private, at most 3 redirects, capped size and time), following a redirect
 * only on the server's own host, so the password never leaves it.
 */
async function davRequest(
  desc: CaldavDescriptor,
  password: string,
  method: string,
  depth: string,
  body: string,
  opts: Opts,
): Promise<{ status: number; text: string; url: URL }> {
  const { server, calendar } = checkedUrls(desc);
  const headers = {
    authorization: basicAuth(desc.username, password),
    depth,
    "content-type": "application/xml; charset=utf-8",
  };
  const res = await safeFetch(
    calendar,
    { method, headers, body, signal: opts.signal },
    {
      fetch: opts.fetch,
      resolve: opts.resolve,
      allowHop: (url) => secureCaldavUrl(url.href) !== null && calendarBoundToServer(server, url),
    },
  ).catch((err: unknown) => {
    // Only fixed codes: a transport error's message names the URL, and never the password's header.
    if (err instanceof UnsafeDestination) throw new Error("caldav_unsafe_destination");
    if (err instanceof ResponseTooLarge) throw new Error("caldav_too_large");
    if (err instanceof Error && err.message === "redirect_refused") throw new Error("caldav_redirect_refused");
    if (err instanceof Error && err.message === "too_many_redirects") throw new Error("caldav_too_many_redirects");
    throw new Error("caldav_unreachable");
  });
  return { status: res.status, text: answerText(res, method === "REPORT"), url: res.url };
}

/**
 * A DAV answer's body; a refusal throws (CaldavAuthFailed for the password). A
 * REPORT must answer a 207 multistatus: a 200 maintenance or portal page would
 * otherwise read as an empty calendar, all free, and its mirror deleted.
 */
function answerText(res: SafeResponse, multistatus: boolean): string {
  if (res.status === 401 || res.status === 403) throw new CaldavAuthFailed(res.status);
  if (res.status !== 207 && (res.status < 200 || res.status >= 300)) {
    throw new Error(`caldav_report_failed:${res.status}`);
  }
  if (multistatus && (res.status !== 207 || !/<(?:[\w-]+:)?multistatus[\s>]/.test(res.text))) {
    throw new Error(`caldav_not_multistatus:${res.status}`);
  }
  return res.text;
}

function decodeXml(text: string): string {
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(text);
  if (cdata) return cdata[1];
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * At most this many resources from one REPORT: a window never holds more on a
 * real calendar. Past it the read throws (FeedTooLarge), never a cut-off list:
 * a partial snapshot would tombstone the rest of the mirror and read it as free.
 */
const MAX_RESOURCES = 5000;

/**
 * The [start, end) spans of every `<x:name …>…</x:name>` element, in one pass:
 * each opener pairs with the first closer after it, as a lazy regex would, but
 * the openers and closers are each found once, so a body full of unclosed
 * openers costs linear time, never quadratic.
 */
function elementSpans(xml: string, name: string, limit: number): [number, number][] {
  const open = new RegExp(`<(?:[\\w-]{1,64}:)?${name}(?=[\\s>/])`, "g");
  const close = new RegExp(`</(?:[\\w-]{1,64}:)?${name}\\s*>`, "g");
  const spans: [number, number][] = [];
  let closer = close.exec(xml);
  for (let opener = open.exec(xml); opener && closer && spans.length < limit; opener = open.exec(xml)) {
    while (closer && closer.index < opener.index) closer = close.exec(xml);
    if (!closer) break;
    const end = closer.index + closer[0].length;
    spans.push([opener.index, end]);
    open.lastIndex = end;
    closer = close.exec(xml);
  }
  return spans;
}

/** The text inside the first `<x:name …>…</x:name>`; undefined when there is none. */
function elementText(xml: string, name: string): string | undefined {
  const span = elementSpans(xml, name, 1)[0];
  if (!span) return undefined;
  const element = xml.slice(span[0], span[1]);
  const start = element.indexOf(">");
  const end = element.lastIndexOf("<");
  if (start < 0 || end <= start || element[start - 1] === "/") return undefined;
  return element.slice(start + 1, end);
}

/** (href, ics) pairs from a calendar-query multistatus, whatever the namespace prefixes. */
export function parseCalendarData(xml: string, base: URL): { url: string; ics: string }[] {
  const out: { url: string; ics: string }[] = [];
  const spans = elementSpans(xml, "response", MAX_RESOURCES + 1);
  if (spans.length > MAX_RESOURCES) throw new FeedTooLarge("caldav_resources");
  for (const [start, end] of spans) {
    const response = xml.slice(start, end);
    const href = elementText(response, "href");
    const data = elementText(response, "calendar-data");
    if (!href || data === undefined) continue;
    const ics = decodeXml(data);
    if (!ics.trim()) continue;
    out.push({ url: new URL(decodeXml(href.trim()), base).href, ics });
  }
  return out;
}

const QUERY = (win: Window) => `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><d:getetag/><c:calendar-data/></d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="${caldavTime(win.timeMin)}" end="${caldavTime(win.timeMax)}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;

/**
 * One calendar's VEVENT resources in the window (the REPORT the desktop sends,
 * caldav.rs calendar_caldav_events_sync), tagged with the calendar's URL as the
 * desktop tags them. Throws on any refusal: never an empty calendar.
 */
export async function caldavResources(
  desc: CaldavDescriptor,
  password: string,
  win: Window,
  opts: Opts = {},
): Promise<{ ics: string; url: string; calendarId: string }[]> {
  const res = await davRequest(desc, password, "REPORT", "1", QUERY(win), opts);
  const calendarId = checkedUrls(desc).calendar.href;
  return parseCalendarData(res.text, res.url).map((r) => ({ ics: r.ics, url: r.url, calendarId }));
}

/** Whether the server takes this password for the calendar (calendar-live-web's check before storing). */
export async function caldavCheck(
  desc: CaldavDescriptor,
  password: string,
  opts: Opts = {},
): Promise<"ok" | "auth_failed" | "unreachable"> {
  try {
    await davRequest(
      desc,
      password,
      "PROPFIND",
      "0",
      '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
      opts,
    );
    return "ok";
  } catch (err) {
    return err instanceof CaldavAuthFailed ? "auth_failed" : "unreachable";
  }
}

/**
 * The calendar's busy blocks in the range, read live: the window's resources
 * through the app's ICS mapper (repeats expanded, overrides and exceptions
 * applied), cancelled events left out, an all-day event on the host's day.
 * Throws when a resource didn't parse: an unreadable calendar is never free.
 */
export async function caldavBusy(
  desc: CaldavDescriptor,
  password: string,
  range: Window & { zone: string },
  opts: Opts = {},
): Promise<Busy[]> {
  return icsBusyBlocks(await caldavResources(desc, password, range, opts), range);
}

/**
 * Busy blocks from ICS resources (CalDAV or a feed) through the app's mapper:
 * repeats expanded, cancelled events left out, an all-day event on the host's
 * day and a floating time on the host's wall clock. Throws when a resource
 * didn't parse: an unreadable calendar is never free.
 */
export function icsBusyBlocks(
  resources: { ics: string; calendarId?: string }[],
  range: Window & { zone: string },
): Busy[] {
  const snapshot = mapIcsSnapshot(resources, { ...range, floatingZone: range.zone });
  if (!snapshot.complete) throw new Error("ics_unparseable_resource");
  const out: Busy[] = [];
  for (const event of snapshot.events) {
    if (event.status === "cancelled") continue;
    if (event.allDay) {
      out.push({ start: zonedMidnight(event.startsAt, range.zone), end: zonedMidnight(event.endsAt, range.zone) });
    } else {
      out.push({ start: event.startsAt, end: event.endsAt });
    }
  }
  return out;
}

/** The mapper's local midnight (this runtime's zone) as midnight of the same day in `zone`. */
export function zonedMidnight(localMidnightIso: string, zone: string): string {
  const d = new Date(localMidnightIso);
  return zonedTimeToUtc(d.getFullYear(), d.getMonth() + 1, d.getDate(), 0, 0, zone || "UTC").toISOString();
}

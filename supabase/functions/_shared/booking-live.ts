/**
 * Always-fresh availability (booking-live-availability): at availability time
 * a booking page reads the host's calendars live, the way Calendly and Macro
 * do, for every counted calendar the server can reach. Each provider is one
 * LiveBusySource; all run in parallel under a short timeout. A calendar a live
 * read covered is current whatever its mirror (booking-busy.ts calendarUse);
 * one it didn't cover (provider down, token revoked, a timeout, no stored
 * credential) falls back to the mirror and its 45-minute window. CalDAV and ICS
 * are read only with a password or address the host gave the server.
 *
 * Pure apart from what the sources do; booking-public wires them to Google
 * freeBusy, Graph calendarView, a CalDAV REPORT and an ICS feed.
 */

import { safeErrorCode } from "./safe-fetch.ts";

export type Busy = { start: string; end: string };

/** A host calendar account as the live read sees it (calendar_accounts columns). */
export type LiveAccount = { id: string; provider: unknown; external_id: unknown; sync_token?: unknown };

/** The window read, widened to whole hours (liveRange), and the host's zone for all-day events. */
export type LiveRange = { timeMin: string; timeMax: string; zone: string };

export type LiveSourceResult = { covered: string[]; busy: Busy[] };

/** One provider's live busy read: the counted accounts of its provider in, what it vouches for out. */
export interface LiveBusySource {
  readonly provider: string;
  read(accounts: LiveAccount[], range: LiveRange, signal: AbortSignal): Promise<LiveSourceResult>;
}

/** What a live read found: the accounts it covered and their busy blocks. */
export type LiveRead = { covered: Set<string>; busy: Busy[] };

/** How long one provider's read may take before booking falls back to the mirror. */
export const LIVE_READ_TIMEOUT_MS = 3000;
/** How long a host's live read answers page loads. A booking always reads fresh. */
export const LIVE_CACHE_TTL_MS = 60_000;

const HOUR = 3_600_000;

/** The live read's range: [from, to] widened to whole hours, so loads a minute apart share one read. */
export function liveRange(from: Date, to: Date, zone: string): LiveRange {
  return {
    timeMin: new Date(Math.floor(from.getTime() / HOUR) * HOUR).toISOString(),
    timeMax: new Date(Math.ceil(to.getTime() / HOUR) * HOUR).toISOString(),
    zone,
  };
}

export function liveCacheKey(linkId: string, hostId: string, ids: Iterable<string>, range: LiveRange): string {
  return JSON.stringify([linkId, hostId, [...ids].sort(), range.timeMin, range.timeMax, range.zone]);
}

/** A small in-memory cache per function instance: best effort, never shared between hosts' keys. */
export class LiveBusyCache {
  private readonly entries = new Map<string, { at: number; value: LiveRead }>();
  private readonly ttl: number;
  private readonly max: number;
  private readonly now: () => number;

  constructor(opts: { ttlMs?: number; max?: number; now?: () => number } = {}) {
    this.ttl = opts.ttlMs ?? LIVE_CACHE_TTL_MS;
    this.max = opts.max ?? 500;
    this.now = opts.now ?? Date.now;
  }

  get(key: string): LiveRead | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (this.now() - hit.at >= this.ttl) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: LiveRead): void {
    this.entries.delete(key);
    this.entries.set(key, { at: this.now(), value });
    while (this.entries.size > this.max) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
  }
}

/**
 * The host's live read through the cache: a page load may take a read under a
 * minute old; a booking (`fresh`) always reads again, right before it commits,
 * and leaves its read for the next page load.
 */
export async function cachedLiveRead(
  cache: LiveBusyCache,
  key: string,
  fresh: boolean,
  read: () => Promise<LiveRead>,
): Promise<LiveRead> {
  if (!fresh) {
    const hit = cache.get(key);
    if (hit) return hit;
  }
  const value = await read();
  cache.set(key, value);
  return value;
}

/** A source's read, abandoned (and its requests aborted) past the timeout. */
async function boundedRead(
  source: LiveBusySource,
  accounts: LiveAccount[],
  range: LiveRange,
  timeoutMs: number,
): Promise<LiveSourceResult | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, timeoutMs);
  });
  try {
    const read = source.read(accounts, range, controller.signal).catch((err: unknown) => {
      // A code only: a feed's address must never reach the logs.
      console.warn("[booking-live] live read failed:", source.provider, safeErrorCode(err, "read_failed"));
      return null;
    });
    const out = await Promise.race([read, timeout]);
    if (out === null && controller.signal.aborted) {
      console.warn("[booking-live] live read timed out:", source.provider);
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Every counted calendar's live busy read, the providers in parallel. Never
 * throws: a provider that failed or ran out of time covers nothing, and its
 * calendars fall back to the mirror.
 */
export async function readLiveBusy(
  accounts: readonly LiveAccount[],
  busyIds: ReadonlySet<string>,
  sources: readonly LiveBusySource[],
  range: LiveRange,
  opts: { timeoutMs?: number } = {},
): Promise<LiveRead> {
  const byProvider = new Map<string, LiveAccount[]>();
  for (const account of accounts) {
    const provider = typeof account.provider === "string" ? account.provider : "";
    if (!busyIds.has(account.id) || !provider) continue;
    byProvider.set(provider, [...(byProvider.get(provider) ?? []), account]);
  }
  const reads = [...byProvider].flatMap(([provider, asked]) => {
    const source = sources.find((s) => s.provider === provider);
    if (!source) return [];
    return [
      boundedRead(source, asked, range, opts.timeoutMs ?? LIVE_READ_TIMEOUT_MS).then((out) => ({ asked, out })),
    ];
  });
  const live: LiveRead = { covered: new Set(), busy: [] };
  for (const { asked, out } of await Promise.all(reads)) {
    if (!out) continue;
    const askedIds = new Set(asked.map((a) => a.id));
    // A source vouches only for what it was asked about.
    for (const id of out.covered) if (askedIds.has(id)) live.covered.add(id);
    live.busy.push(...out.busy);
  }
  return live;
}

// ── Google: freeBusy over every counted calendar of each login ────────────────

/** `google:<email>` (the whole login) or `google:<email>:<calendarId>`; null for anything else. */
export function googleAccountRef(externalId: unknown): { email: string; calendarId: string | null } | null {
  if (typeof externalId !== "string" || !externalId.startsWith("google:")) return null;
  const rest = externalId.slice("google:".length);
  const colon = rest.indexOf(":");
  const email = (colon < 0 ? rest : rest.slice(0, colon)).trim().toLowerCase();
  if (!email) return null;
  const calendarId = colon < 0 ? null : rest.slice(colon + 1) || null;
  return { email, calendarId };
}

export type GoogleLiveDeps = {
  /** A usable access token for the host's login, or null (none stored, revoked, unavailable). */
  tokenFor(email: string): Promise<string | null>;
  /** Every calendar id the login lists (a whole-login row reads them all). Throws when it can't. */
  listCalendars(token: string, signal: AbortSignal): Promise<string[]>;
  /** freeBusy per calendar id: its blocks, or null when Google answered that calendar with an error. */
  freeBusy(token: string, ids: string[], range: LiveRange, signal: AbortSignal): Promise<Map<string, Busy[] | null>>;
};

export function googleLiveSource(deps: GoogleLiveDeps): LiveBusySource {
  return {
    provider: "google",
    async read(accounts, range, signal) {
      const logins = new Map<string, { account: LiveAccount; calendarId: string | null }[]>();
      for (const account of accounts) {
        const ref = googleAccountRef(account.external_id);
        if (!ref) continue;
        logins.set(ref.email, [...(logins.get(ref.email) ?? []), { account, calendarId: ref.calendarId }]);
      }
      const results = await Promise.all(
        [...logins].map(([email, rows]) => readGoogleLogin(deps, email, rows, range, signal)),
      );
      return {
        covered: results.flatMap((r) => r.covered),
        busy: results.flatMap((r) => r.busy),
      };
    },
  };
}

async function readGoogleLogin(
  deps: GoogleLiveDeps,
  email: string,
  rows: { account: LiveAccount; calendarId: string | null }[],
  range: LiveRange,
  signal: AbortSignal,
): Promise<LiveSourceResult> {
  const none = { covered: [], busy: [] };
  const token = await deps.tokenFor(email).catch(() => null);
  if (!token) return none;
  // A whole-login row reads every calendar the login lists; none when the list failed.
  const listed = rows.some((row) => row.calendarId === null)
    ? await deps.listCalendars(token, signal).catch(() => null)
    : null;
  const ids = new Set<string>(listed ?? []);
  for (const row of rows) if (row.calendarId) ids.add(row.calendarId);
  if (ids.size === 0) return none;
  const answer = await deps.freeBusy(token, [...ids].sort(), range, signal);
  return coveredLogin(rows, listed, answer);
}

/** Which rows a login's freeBusy answer covers, and their blocks (each calendar once). */
function coveredLogin(
  rows: { account: LiveAccount; calendarId: string | null }[],
  listed: string[] | null,
  answer: Map<string, Busy[] | null>,
): LiveSourceResult {
  const out: LiveSourceResult = { covered: [], busy: [] };
  const read = new Set<string>();
  for (const row of rows) {
    const calendars = row.calendarId ? [row.calendarId] : listed;
    if (!calendars) continue;
    const blocks = calendars.map((id) => answer.get(id));
    if (blocks.some((b) => b == null)) continue;
    out.covered.push(row.account.id);
    calendars.forEach((id, i) => {
      if (read.has(id)) return;
      read.add(id);
      out.busy.push(...(blocks[i] as Busy[]));
    });
  }
  return out;
}

// ── Outlook: every calendar of each login, through Graph ──────────────────────

export type MicrosoftLiveDeps = {
  tokenFor(email: string): Promise<string | null>;
  listCalendars(token: string, signal: AbortSignal): Promise<string[]>;
  /** One calendar's busy blocks in the range. Throws when it can't read them whole. */
  calendarBusy(token: string, calendarId: string, range: LiveRange, signal: AbortSignal): Promise<Busy[]>;
};

/** `outlook:<email>` → the email, lowercased. */
function outlookEmail(externalId: unknown): string | null {
  if (typeof externalId !== "string" || !externalId.startsWith("outlook:")) return null;
  const email = externalId.slice("outlook:".length).trim().toLowerCase();
  return email && !email.includes(":") ? email : null;
}

export function microsoftLiveSource(deps: MicrosoftLiveDeps): LiveBusySource {
  return {
    provider: "microsoft",
    async read(accounts, range, signal) {
      const results = await Promise.all(
        accounts.map(async (account): Promise<LiveSourceResult> => {
          const email = outlookEmail(account.external_id);
          const token = email ? await deps.tokenFor(email).catch(() => null) : null;
          if (!token) return { covered: [], busy: [] };
          try {
            const calendars = await deps.listCalendars(token, signal);
            const blocks = await Promise.all(calendars.map((id) => deps.calendarBusy(token, id, range, signal)));
            return { covered: [account.id], busy: blocks.flat() };
          } catch {
            return { covered: [], busy: [] };
          }
        }),
      );
      return { covered: results.flatMap((r) => r.covered), busy: results.flatMap((r) => r.busy) };
    },
  };
}

// ── CalDAV: a calendar the host gave the server its password for ──────────────

export type CaldavLiveDescriptor = { serverUrl: string; username: string; calendarUrl: string };

export type CaldavLiveDeps = {
  /** The stored password for this server and username, or null when the host never gave one. */
  passwordFor(desc: CaldavLiveDescriptor): Promise<string | null>;
  busy(desc: CaldavLiveDescriptor, password: string, range: LiveRange, signal: AbortSignal): Promise<Busy[]>;
};

function caldavDescriptorOf(syncToken: unknown): CaldavLiveDescriptor | null {
  if (typeof syncToken !== "string") return null;
  try {
    const d = JSON.parse(syncToken) as Record<string, unknown>;
    if (d.kind !== "caldav") return null;
    const { serverUrl, username, calendarUrl } = d;
    if (typeof serverUrl !== "string" || typeof username !== "string" || typeof calendarUrl !== "string") return null;
    if (!serverUrl || !username || !calendarUrl) return null;
    return { serverUrl, username, calendarUrl };
  } catch {
    return null;
  }
}

export function caldavLiveSource(deps: CaldavLiveDeps): LiveBusySource {
  return {
    provider: "caldav",
    async read(accounts, range, signal) {
      const results = await Promise.all(
        accounts.map(async (account): Promise<LiveSourceResult> => {
          const desc = caldavDescriptorOf(account.sync_token);
          if (!desc) return { covered: [], busy: [] };
          try {
            const password = await deps.passwordFor(desc);
            if (!password) return { covered: [], busy: [] };
            return { covered: [account.id], busy: await deps.busy(desc, password, range, signal) };
          } catch {
            return { covered: [], busy: [] };
          }
        }),
      );
      return { covered: results.flatMap((r) => r.covered), busy: results.flatMap((r) => r.busy) };
    },
  };
}

// ── ICS: a feed the host gave the server its address for ─────────────────────

export type IcsLiveDeps = {
  /** The stored address of this feed calendar, or null when the host never gave one. */
  urlFor(account: LiveAccount): Promise<string | null>;
  busy(url: string, range: LiveRange, signal: AbortSignal): Promise<Busy[]>;
};

export function icsLiveSource(deps: IcsLiveDeps): LiveBusySource {
  return {
    provider: "ics",
    async read(accounts, range, signal) {
      const results = await Promise.all(
        accounts.map(async (account): Promise<LiveSourceResult> => {
          try {
            const url = await deps.urlFor(account);
            if (!url) return { covered: [], busy: [] };
            return { covered: [account.id], busy: await deps.busy(url, range, signal) };
          } catch {
            return { covered: [], busy: [] };
          }
        }),
      );
      return { covered: results.flatMap((r) => r.covered), busy: results.flatMap((r) => r.busy) };
    },
  };
}

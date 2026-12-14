/** The one retry policy for reads the app makes on its own. A refusal that
 * won't change by asking again (a 4xx: RLS saying no, a missing function) is
 * not retried, so it shows instead of looping. Anything else (408, 429, 5xx,
 * the network) backs off exponentially with jitter, capped at 60 s, and waits
 * at least as long as the server's last Retry-After. */

export const RETRY_CAP_MS = 60_000;

/** PostgREST's error table: a Postgres or PostgREST code → its HTTP status. */
const CODE_STATUS: Record<string, number> = {
  "23503": 409,
  "23505": 409,
  "25006": 405,
  "42501": 403,
  "42883": 404,
  "42P01": 404,
  "42P17": 500,
  P0001: 400,
  PGRST000: 503,
  PGRST001: 503,
  PGRST002: 503,
  PGRST003: 504,
  PGRST103: 416,
  PGRST105: 405,
  PGRST106: 406,
  PGRST107: 415,
  PGRST116: 406,
  PGRST117: 405,
  PGRST201: 300,
  PGRST202: 404,
  PGRST203: 300,
  PGRST205: 404,
  PGRST301: 401,
  PGRST302: 401,
  PGRST303: 401,
};

/** Classes of codes, by prefix; any other Postgres code is a 400. */
const PREFIX_STATUS: [string, number][] = [
  ["PGRST1", 400],
  ["PGRST2", 400],
  ["PGRST", 500],
  ["08", 503],
  ["53", 503],
  ["0L", 403],
  ["0P", 403],
  ["28", 403],
  ...["09", "25", "2D", "38", "39", "3B", "40", "54", "55", "57", "58", "F0", "HV", "P0", "XX"].map(
    (p): [string, number] => [p, 500],
  ),
];

/** The HTTP status behind a failure, or null when there is none (the network). */
export function failureStatus(e: unknown): number | null {
  if (typeof e !== "object" || e === null) return null;
  const { status, code } = e as { status?: unknown; code?: unknown };
  if (typeof status === "number" && status >= 100) return status;
  if (typeof code !== "string") return null;
  if (code in CODE_STATUS) return CODE_STATUS[code]!;
  const prefixed = PREFIX_STATUS.find(([p]) => code.startsWith(p));
  if (prefixed) return prefixed[1];
  return /^[0-9A-Z]{5}$/.test(code) ? 400 : null;
}

/** A 4xx other than 401 (the token is refreshed), 408 and 429: asking again won't help. */
export function isPersistentRefusal(e: unknown): boolean {
  const status = failureStatus(e);
  return status !== null && status >= 400 && status < 500 && ![401, 408, 429].includes(status);
}

/** Until when the server asked everyone to wait (epoch ms). */
let retryAfterUntil = 0;

/** Note a 429's or 503's Retry-After (seconds or an HTTP date). */
/** The wait a 429 or 503 gets when its Retry-After can't be read. */
const UNSEEN_RETRY_AFTER_MS = 5_000;

export function noteRetryAfter(res: Response): void {
  if (res.status !== 429 && res.status !== 503) return;
  const header = res.headers.get("Retry-After")?.trim();
  if (!header) {
    // Cross-origin, the browser hides a header the API doesn't expose (the
    // Supabase gateway exposes no Retry-After): a refusal under load still
    // keeps everyone off for a short while.
    retryAfterUntil = Math.max(retryAfterUntil, Date.now() + UNSEEN_RETRY_AFTER_MS);
    return;
  }
  const until = /^\d+$/.test(header) ? Date.now() + Number(header) * 1000 : Date.parse(header);
  if (Number.isNaN(until)) return;
  retryAfterUntil = Math.max(retryAfterUntil, until);
}

export function resetRetryAfterForTests(): void {
  retryAfterUntil = 0;
}

/** Waits between tries: equal jitter over `base·2^n`, capped, never before a Retry-After. */
export class RetryPolicy {
  private tries = 0;
  private readonly baseMs: number;
  private readonly capMs: number;
  private readonly random: () => number;

  constructor(opts: { baseMs?: number; capMs?: number; random?: () => number } = {}) {
    this.baseMs = opts.baseMs ?? 1000;
    this.capMs = Math.min(opts.capMs ?? RETRY_CAP_MS, RETRY_CAP_MS);
    this.random = opts.random ?? Math.random;
  }

  /** How long to wait before the next try, or null when it isn't worth one. */
  next(e?: unknown): number | null {
    if (isPersistentRefusal(e)) return null;
    const step = Math.min(this.capMs, this.baseMs * 2 ** Math.min(this.tries, 30));
    this.tries += 1;
    const wait = step / 2 + (this.random() * step) / 2;
    // The server's Retry-After outranks this policy's own cap, never the 60 s one.
    return Math.min(RETRY_CAP_MS, Math.max(wait, retryAfterUntil - Date.now()));
  }

  reset(): void {
    this.tries = 0;
  }
}

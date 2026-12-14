/**
 * Feature flags (SF-7, specs/ship-fast.md; decision permissions.md 2026-11-30).
 *
 * Unfinished work merges and ships hidden behind a flag. Flags are edited in
 * PostHog and evaluated by our `feature-flags` Edge Function, so PostHog never
 * hears who is asking; posthog-js keeps its own flags disabled (lib/analytics.ts).
 *
 * - Every key lives in FLAG_KEYS with its owner and the date it should be gone by.
 * - A flag is off until a value was fetched for this person on this device. The last
 *   fetched values are cached per person (`moduo:flags:<userId>`) and hold while
 *   offline or on an error.
 * - Values are fetched at sign-in, on a workspace switch, every FLAG_REFRESH_MS, and
 *   on a return once the last fetch is that old, by one tab per person (DP-2). With the function's 60 s cache a
 *   change in PostHog shows within 10 minutes.
 * - In development and on staging, `?flag=<key>` forces a flag on, `?flag=-<key>` off,
 *   and `?flag=reset` clears them, for this browser profile. Production ignores them.
 *
 * React reads flags through `useFlag` (hooks/use-flag.ts); the app shell starts and
 * stops the store with `useFlagsSync`.
 */

import { getRuntime } from "./runtime";
import { registerPoll } from "./sync/conductor/leader";

export type FlagMeta = {
  /** Who removes the flag once the work ships. */
  owner: "mike" | "maciej";
  /** YYYY-MM-DD: when the flag (and the gate) should be gone. */
  removeBy: `${number}-${number}-${number}`;
};

/**
 * Every flag the app knows. Add a key here (with owner and removeBy), gate the
 * surface with it, and create the flag in PostHog; a key PostHog doesn't know is off.
 */
export const FLAG_KEYS = {
  // Mail v4 (specs/mail-v4.md): goes when MV4-14 switches it on for everyone.
  "mail-v4": { owner: "maciej", removeBy: "2027-03-31" },
  // Search and New, one bar for ⌘K and ⌘N (specs/search-and-new.md): goes when SN-14
  // switches it on and removes the palette and Quick capture.
  "search-and-new": { owner: "maciej", removeBy: "2027-03-31" },
} as const satisfies Record<string, FlagMeta>;

export type FlagKey = keyof typeof FLAG_KEYS;

export type FlagEnvironment = "production" | "staging" | "preview" | "development";

/** Who is signed in and where the app runs: what the flags are evaluated for. */
export type FlagContext = {
  userId: string;
  workspaceId: string | null;
  platform: "web" | "desktop";
  environment: FlagEnvironment;
  build: string;
};

/** The refetch interval. Nine minutes plus the function's 60 s cache keeps a change within ten. */
export const FLAG_REFRESH_MS = 9 * 60_000;

const CACHE_PREFIX = "moduo:flags:";
const OVERRIDES_KEY = "moduo:flags:overrides";
const KEY_SHAPE = /^[a-z0-9][a-z0-9_-]{0,99}$/i;

type Values = Record<string, boolean>;

let context: FlagContext | null = null;
let values: Values = {};
let overrides: Values = {};
let lastFetchAt = 0;
/** Bumped on every start and stop: an answer for an older context is dropped. */
let generation = 0;
let inFlight: { generation: number; promise: Promise<void> } | null = null;
let stopPoll: (() => void) | null = null;
let version = 0;
const listeners = new Set<() => void>();

// ── Storage (each access guarded: private windows and blocked storage throw) ──

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not cached: the next start fetches again.
  }
}

function asValues(value: unknown): Values {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const out: Values = {};
  for (const [key, on] of Object.entries(value)) if (typeof on === "boolean") out[key] = on;
  return out;
}

function readCache(userId: string): Values {
  const cached = readJson(`${CACHE_PREFIX}${userId}`);
  return typeof cached === "object" && cached !== null
    ? asValues((cached as { flags?: unknown }).flags)
    : {};
}

// ── Overrides ─────────────────────────────────────────────────────────────────

function overridesAllowed(environment: FlagEnvironment): boolean {
  return environment === "development" || environment === "staging";
}

/** The saved overrides plus this URL's `?flag=` params, saved back for this profile. */
function loadOverrides(): Values {
  let next = asValues(readJson(OVERRIDES_KEY));
  let params: string[] = [];
  try {
    params = new URLSearchParams(window.location.search).getAll("flag");
  } catch {
    params = [];
  }
  if (params.length === 0) return next;
  for (const param of params) {
    const raw = param.trim();
    if (raw === "reset") {
      next = {};
      continue;
    }
    const off = raw.startsWith("-");
    const key = off ? raw.slice(1) : raw;
    if (KEY_SHAPE.test(key)) next[key] = !off;
  }
  writeJson(OVERRIDES_KEY, next);
  return next;
}

// ── The store ─────────────────────────────────────────────────────────────────

function sameValues(a: Values, b: Values): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => b[k] === a[k]);
}

/**
 * What React reads: a new object, with a new `on`, whenever a value or
 * readiness changes. The React Compiler memoizes on `flags.on` itself, so the
 * function must change identity too, or a memo over it never recomputes.
 * `ready` is false until the store was started for a person (its cached
 * values and overrides are loaded): code that acts on "flag off" (the
 * unknown-route redirect) waits for it.
 */
export type FlagsSnapshot = { version: number; ready: boolean; on: (key: FlagKey) => boolean };

let snapshot: FlagsSnapshot = { version, ready: false, on: (key) => flagOn(key) };

function publish(): void {
  version += 1;
  snapshot = { version, ready: context !== null, on: (key) => flagOn(key) };
  for (const listener of [...listeners]) listener();
}

function set(nextValues: Values, nextOverrides: Values = overrides): void {
  if (sameValues(values, nextValues) && sameValues(overrides, nextOverrides)) {
    if (snapshot.ready !== (context !== null)) publish();
    return;
  }
  values = nextValues;
  overrides = nextOverrides;
  publish();
}

/** The refetch clock, one tab per person (DP-2): the leading tab fetches every
 * FLAG_REFRESH_MS and on a return once the last fetch is that old, and every
 * tab of the person takes the values it got. */
function startTimers(): void {
  stopTimers();
  const ctx = context;
  if (!ctx) return;
  stopPoll = registerPoll(
    {
      key: `flags:${ctx.userId}:${ctx.workspaceId ?? ""}`,
      everyMs: FLAG_REFRESH_MS,
      returnMs: FLAG_REFRESH_MS,
      read: () => refreshFlags({ force: true }).then(() => values),
    },
    (next: Values) => {
      if (context === ctx) set(asValues(next));
    },
  );
}

function stopTimers(): void {
  stopPoll?.();
  stopPoll = null;
}

/**
 * Fetches the values for the current context: always with `force`, otherwise only
 * once the last fetch is FLAG_REFRESH_MS old. A failure keeps what the store has.
 */
export function refreshFlags(options: { force?: boolean } = {}): Promise<void> {
  const ctx = context;
  if (!ctx) return Promise.resolve();
  if (!options.force && Date.now() - lastFetchAt < FLAG_REFRESH_MS) return Promise.resolve();
  if (inFlight && inFlight.generation === generation) return inFlight.promise;
  const runtime = getRuntime();
  if (!runtime) return Promise.resolve();

  const asked = generation;
  const promise = runtime.flags
    .fetch({
      workspaceId: ctx.workspaceId,
      platform: ctx.platform,
      environment: ctx.environment,
      build: ctx.build,
    })
    .then((answer) => {
      // Signed out, another person, or another workspace since: not this context's answer.
      if (asked !== generation) return;
      lastFetchAt = Date.now();
      writeJson(`${CACHE_PREFIX}${ctx.userId}`, { flags: answer.flags, at: answer.at });
      set(asValues(answer.flags));
    })
    .catch(() => {
      // Offline, signed out on the server, or the function isn't set up: keep the last values.
    })
    .finally(() => {
      if (inFlight?.promise === promise) inFlight = null;
    });
  inFlight = { generation: asked, promise };
  return promise;
}

/**
 * Starts (or retargets) the store for this person: their cached values at once,
 * the overrides where allowed, then a fetch. Called again with a new workspace it
 * refetches; with the same context it does nothing.
 */
export function startFlags(next: FlagContext): void {
  const prev = context;
  if (
    prev &&
    prev.userId === next.userId &&
    prev.workspaceId === next.workspaceId &&
    prev.platform === next.platform &&
    prev.environment === next.environment &&
    prev.build === next.build
  ) {
    return;
  }
  generation += 1;
  context = { ...next };
  const samePerson = prev?.userId === next.userId;
  if (!samePerson) lastFetchAt = 0;
  set(
    samePerson ? values : readCache(next.userId),
    overridesAllowed(next.environment) ? loadOverrides() : {},
  );
  startTimers();
  void refreshFlags({ force: true });
}

/** Signed out: every flag off, no more fetches. The person's cache stays on the device. */
export function stopFlags(): void {
  generation += 1;
  context = null;
  inFlight = null;
  lastFetchAt = 0;
  stopTimers();
  set({}, {});
}

/** Whether a flag is on for the signed-in person: an allowed override, else the fetched value, else off. */
export function flagOn(key: FlagKey): boolean {
  if (!context) return false;
  const k: string = key;
  if (k in overrides) return overrides[k] === true;
  return values[k] === true;
}

/** useSyncExternalStore's subscribe. */
export function subscribeFlags(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** useSyncExternalStore's snapshot: a number that changes only when a value does. */
export function flagsVersion(): number {
  return version;
}

/** The same until a value changes (useSyncExternalStore's snapshot for `useFlags`). */
export function flagsSnapshot(): FlagsSnapshot {
  return snapshot;
}

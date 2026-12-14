/**
 * Edge Function: feature-flags (SF-7, specs/ship-fast.md; decision permissions.md 2026-11-30)
 *
 * The signed-in app's flag values. Flags are edited in PostHog, but PostHog
 * never hears who is asking: this function fetches the flag definitions with a
 * server-only key, cached 60 s per instance, and evaluates them here
 * (./evaluate.ts) for the caller's user id with the properties the app sends.
 * posthog-js keeps flags disabled and loads only after analytics opt-in
 * (permissions.md 2026-10-07).
 *
 * Deploy with verify_jwt = false: the caller's JWT is verified here with
 * `auth.getUser()` (through `verifiedPerson`), and an app's OAuth token is
 * refused (_shared/app-token.ts).
 *
 * Request: POST, JSON `{ workspace_id?, platform?, environment?, build? }`.
 * These are targeting hints the app asserts about itself; flags hide
 * unfinished UI and never guard data (RLS does that).
 *
 * Secrets:
 *   POSTHOG_FLAGS_KEY      a project secret key (phs_…) with feature_flag:read; set by a person
 *   POSTHOG_PROJECT_TOKEN  the public project key (phc_…), sent as `token` as the SDKs do; optional
 *                          for a project secret key, which names its project (check on staging)
 *   POSTHOG_FLAGS_HOST     optional, https://eu.i.posthog.com (default) or https://us.i.posthog.com
 *
 * Returns:
 *   200 { flags: Record<key, boolean>, at }
 *   400 / 401 / 403 / 405 { error }
 *   503 { error: "not_configured" | "unavailable" }: the app keeps its last values.
 */

import { createClient } from "@supabase/supabase-js";

import { APP_TOKEN_REFUSAL, type UserVerifier, verifiedPerson } from "../_shared/app-token.ts";
import { withAppCors } from "../_shared/cors.ts";
import { parseSecretKeys } from "../_shared/secret-keys.ts";
import { evaluateFlags, type FlagProperties } from "./evaluate.ts";

/** How long one instance reuses PostHog's definitions. */
export const DEFINITIONS_TTL_MS = 60_000;

const POSTHOG_DEFAULT_FLAGS_HOST = "https://eu.i.posthog.com";
/** The only places the flags key may go. */
const POSTHOG_FLAGS_HOSTS = new Set([POSTHOG_DEFAULT_FLAGS_HOST, "https://us.i.posthog.com"]);

/** Each call out (auth server, PostHog) gives up after this; a hung PostHog then falls back to the cached copy. */
export const FETCH_TIMEOUT_MS = 5_000;

const CORS = { methods: "POST, OPTIONS", headers: "authorization, content-type, apikey, x-client-info" };
const MAX_PROPERTY_LENGTH = 100;

type Env = (name: string) => string | undefined;

/** The definitions, from PostHog or this instance's cache; null when the key isn't set up. */
type Definitions = () => Promise<unknown[] | null>;

/** Fetches /flags/definitions, keeps it DEFINITIONS_TTL_MS, and serves the last copy when PostHog fails. */
function postHogDefinitions(env: Env, fetchImpl: typeof fetch, now: () => number): Definitions {
  const key = env("POSTHOG_FLAGS_KEY")?.trim();
  const host = (env("POSTHOG_FLAGS_HOST")?.trim() || POSTHOG_DEFAULT_FLAGS_HOST).replace(/\/+$/, "");
  const token = env("POSTHOG_PROJECT_TOKEN")?.trim();
  if (!key || !POSTHOG_FLAGS_HOSTS.has(host)) return async () => null;

  const url = new URL("/flags/definitions", host);
  if (token) url.searchParams.set("token", token);
  let cached: { flags: unknown[]; at: number } | null = null;
  let inFlight: Promise<unknown[]> | null = null;

  const load = async (): Promise<unknown[]> => {
    // Only the server key goes: nothing about the person who asked.
    const res = await fetchImpl(url.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error(`PostHog answered ${res.status}`);
    const body: unknown = await res.json();
    const flags = typeof body === "object" && body !== null ? (body as { flags?: unknown }).flags : undefined;
    if (!Array.isArray(flags)) throw new Error("PostHog's definitions have no flags list");
    cached = { flags, at: now() };
    return flags;
  };

  return async () => {
    if (cached && now() - cached.at < DEFINITIONS_TTL_MS) return cached.flags;
    inFlight ??= load().finally(() => {
      inFlight = null;
    });
    try {
      return await inFlight;
    } catch (error) {
      if (cached) {
        console.warn("[feature-flags] PostHog failed; serving the last definitions", String(error));
        return cached.flags;
      }
      throw error;
    }
  };
}

/** `fetch` that aborts after FETCH_TIMEOUT_MS unless the caller passed its own signal. */
function withTimeout(fetchImpl: typeof fetch): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchImpl(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS) })) as typeof fetch;
}

/** The auth server, through supabase-js with the injected fetch: `verifiedPerson` calls its `getUser(jwt)`. */
function authServer(env: Env, fetchImpl: typeof fetch): UserVerifier<{ id: string }> {
  const client = createClient(env("SUPABASE_URL") ?? "", parseSecretKeys(env("SUPABASE_SECRET_KEYS")), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchImpl },
  });
  return client.auth;
}

/** The request's targeting properties: short strings only, anything else dropped. */
function readProperties(body: unknown): FlagProperties {
  const source = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const props: FlagProperties = {};
  for (const name of ["workspace_id", "platform", "environment", "build"] as const) {
    const value = source[name];
    if (typeof value === "string" && value.trim() !== "" && value.length <= MAX_PROPERTY_LENGTH) {
      props[name] = value.trim();
    }
  }
  return props;
}

/**
 * The whole function, with its dependencies passed in so the tests can run it
 * in Node: the environment, `fetch` (auth server and PostHog) and the clock.
 * One handler is one instance: it holds the definitions cache and the set of
 * unsupported keys already logged.
 */
export function createFlagsHandler(env: Env, rawFetch: typeof fetch, now: () => number = Date.now) {
  const fetchImpl = withTimeout(rawFetch);
  const definitions = postHogDefinitions(env, fetchImpl, now);
  const loggedUnsupported = new Set<string>();
  let auth: UserVerifier<{ id: string }> | null = null;

  return withAppCors(CORS, async (req: Request) => {
    if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });

    auth ??= authServer(env, fetchImpl);
    const caller = await verifiedPerson(auth, req.headers.get("Authorization"));
    if (caller.kind === "app") return Response.json(APP_TOKEN_REFUSAL, { status: 403 });
    if (caller.kind !== "person") return Response.json({ error: "unauthorized" }, { status: 401 });

    let body: unknown = {};
    const text = await req.text();
    if (text.trim() !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        return Response.json({ error: "bad_request" }, { status: 400 });
      }
    }

    let flags: unknown[] | null;
    try {
      flags = await definitions();
    } catch (error) {
      console.error("[feature-flags] PostHog definitions unavailable", String(error));
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
    if (flags === null) {
      console.warn("[feature-flags] POSTHOG_FLAGS_KEY isn't set (or the host isn't PostHog's)");
      return Response.json({ error: "not_configured" }, { status: 503 });
    }

    const result = evaluateFlags(flags, caller.user.id, readProperties(body));
    for (const key of result.unsupported) {
      if (loggedUnsupported.has(key)) continue;
      loggedUnsupported.add(key);
      console.log("[feature-flags] flag uses a condition the evaluator doesn't support; it is off", key);
    }
    return Response.json({ flags: result.flags, at: new Date(now()).toISOString() });
  });
}

// Under the Supabase runtime only; the tests import createFlagsHandler.
type DenoServe = { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): unknown };
const deno = (globalThis as { Deno?: DenoServe }).Deno;
if (deno) deno.serve(createFlagsHandler((name) => deno.env.get(name), fetch));

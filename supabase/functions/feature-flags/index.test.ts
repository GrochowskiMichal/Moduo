// The feature-flags function (SF-7, specs/ship-fast.md AC16): it verifies the
// caller's JWT itself, fetches the flag definitions from PostHog with the
// server-only key (cached 60 s), and evaluates them here. PostHog never hears
// who is asking: no user id, no token, no property of the person.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";

import { createFlagsHandler, DEFINITIONS_TTL_MS } from "./index.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const WORKSPACE = "22222222-2222-4222-8222-222222222222";
const SUPABASE_URL = "https://project.supabase.co";
const FLAGS_KEY = "phs_server_only_flags_key";
const APP_ORIGIN = "https://app.moduo.app";

function b64url(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A token shaped like a Supabase access token (the auth server is faked, so no signature). */
function jwt(claims: Record<string, unknown>): string {
  return `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(claims)}.c2lnbmF0dXJl`;
}

const TOKEN = jwt({ sub: USER, role: "authenticated" });
const APP_TOKEN = jwt({ sub: USER, role: "authenticated", client_id: "claude" });

const DEFINITIONS = {
  flags: [
    { id: 1, key: "everyone", active: true, filters: { groups: [{ properties: [], rollout_percentage: 100 }] } },
    {
      id: 2,
      key: "this-workspace",
      active: true,
      filters: {
        groups: [
          { properties: [{ key: "workspace_id", operator: "exact", value: [WORKSPACE], type: "person" }], rollout_percentage: 100 },
        ],
      },
    },
    { id: 3, key: "paused", active: false, filters: { groups: [{ properties: [], rollout_percentage: 100 }] } },
  ],
  group_type_mapping: {},
  cohorts: {},
};

type Call = { url: string; method: string; headers: Record<string, string>; body: string };

let env: Record<string, string | undefined>;
let calls: Call[];
let now: number;
let posthogAnswer: () => Response;

const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((value, key) => {
    headers[key] = value;
  });
  calls.push({ url, method: init?.method ?? "GET", headers, body: typeof init?.body === "string" ? init.body : "" });
  if (url.startsWith(`${SUPABASE_URL}/auth/v1/user`)) {
    return headers.authorization === `Bearer ${TOKEN}`
      ? Response.json({ id: USER, aud: "authenticated" })
      : Response.json({ msg: "invalid JWT" }, { status: 401 });
  }
  if (url.includes("posthog.com")) return posthogAnswer();
  return new Response("unexpected", { status: 599 });
}) as typeof fetch;

function handler() {
  return createFlagsHandler((name) => env[name], fakeFetch, () => now);
}

function request(init: { token?: string | null; method?: string; body?: unknown; origin?: string } = {}) {
  const headers = new Headers({ "content-type": "application/json", origin: init.origin ?? APP_ORIGIN });
  const token = init.token === undefined ? TOKEN : init.token;
  if (token) headers.set("authorization", `Bearer ${token}`);
  const method = init.method ?? "POST";
  return new Request(`${SUPABASE_URL}/functions/v1/feature-flags`, {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(init.body ?? { platform: "web", environment: "production", build: "1.0.0" }) : undefined,
  });
}

const posthogCalls = () => calls.filter((c) => c.url.includes("posthog.com"));

beforeEach(() => {
  env = {
    SUPABASE_URL,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_test" }),
    POSTHOG_FLAGS_KEY: FLAGS_KEY,
  };
  calls = [];
  now = Date.parse("2026-11-30T12:00:00Z");
  posthogAnswer = () => Response.json(DEFINITIONS);
  rs.spyOn(console, "log").mockImplementation(() => {});
  rs.spyOn(console, "warn").mockImplementation(() => {});
  rs.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  rs.restoreAllMocks();
});

describe("who may ask", () => {
  it("refuses a request without a token, with a malformed one, or one the auth server rejects", async () => {
    const serve = handler();
    for (const token of [null, "not-a-jwt", jwt({ sub: "someone" })]) {
      const res = await serve(request({ token }));
      expect(res.status, String(token)).toBe(401);
    }
    expect(posthogCalls()).toEqual([]);
  });

  it("refuses an app's OAuth token", async () => {
    const res = await handler()(request({ token: APP_TOKEN }));
    expect(res.status).toBe(403);
    expect(posthogCalls()).toEqual([]);
  });

  it("takes only POST, and answers the app's preflight", async () => {
    const serve = handler();
    expect((await serve(request({ method: "GET" }))).status).toBe(405);
    const preflight = await serve(new Request(`${SUPABASE_URL}/functions/v1/feature-flags`, { method: "OPTIONS", headers: { origin: APP_ORIGIN } }));
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(APP_ORIGIN);
  });
});

describe("evaluating", () => {
  it("answers each flag's value for the caller, with the time", async () => {
    const res = await handler()(request({ body: { workspace_id: WORKSPACE, platform: "desktop", environment: "production", build: "1.0.0" } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.flags).toEqual({ everyone: true, "this-workspace": true, paused: false });
    expect(body.at).toBe("2026-11-30T12:00:00.000Z");
  });

  it("re-evaluates per request: another workspace gets that workspace's values", async () => {
    const res = await handler()(request({ body: { workspace_id: "33333333-3333-4333-8333-333333333333" } }));
    expect((await res.json()).flags["this-workspace"]).toBe(false);
  });
});

describe("what PostHog sees (AC16)", () => {
  it("is asked only for the definitions, with the server key, and never hears about the person", async () => {
    const res = await handler()(request({ body: { workspace_id: WORKSPACE, platform: "desktop", environment: "production", build: "1.0.0" } }));
    expect(res.status).toBe(200);
    const asked = posthogCalls();
    expect(asked).toHaveLength(1);
    expect(asked[0].method).toBe("GET");
    expect(new URL(asked[0].url).origin).toBe("https://eu.i.posthog.com");
    expect(new URL(asked[0].url).pathname).toBe("/flags/definitions");
    expect(asked[0].headers.authorization).toBe(`Bearer ${FLAGS_KEY}`);
    expect(asked[0].body).toBe("");
    const everything = JSON.stringify(asked);
    for (const secret of [USER, TOKEN, WORKSPACE, "desktop"]) expect(everything).not.toContain(secret);
  });

  it("caches the definitions for 60 s per instance", async () => {
    const serve = handler();
    await serve(request());
    now += DEFINITIONS_TTL_MS - 1;
    await serve(request());
    expect(posthogCalls()).toHaveLength(1);
    now += 2;
    await serve(request());
    expect(posthogCalls()).toHaveLength(2);
  });

  it("is never asked when the flags key isn't set: 503, so the app keeps what it has", async () => {
    env.POSTHOG_FLAGS_KEY = undefined;
    const res = await handler()(request());
    expect(res.status).toBe(503);
    expect(posthogCalls()).toEqual([]);
  });

  it("only ever gets the key on PostHog's own hosts", async () => {
    env.POSTHOG_FLAGS_HOST = "https://evil.example.com";
    const res = await handler()(request());
    expect(res.status).toBe(503);
    expect(calls.some((c) => c.url.includes("evil.example.com"))).toBe(false);
  });

  it("answers 503 when PostHog fails and nothing is cached, and the last definitions when something is", async () => {
    posthogAnswer = () => new Response("down", { status: 502 });
    const cold = handler();
    expect((await cold(request())).status).toBe(503);

    posthogAnswer = () => Response.json(DEFINITIONS);
    const warm = handler();
    await warm(request());
    posthogAnswer = () => new Response("down", { status: 502 });
    now += DEFINITIONS_TTL_MS + 1;
    const res = await warm(request());
    expect(res.status).toBe(200);
    expect((await res.json()).flags.everyone).toBe(true);
  });
});

describe("whose flags (SF-7 review)", () => {
  it("evaluates for the token's person, whatever id the body claims", async () => {
    const OTHER = "33333333-3333-4333-8333-333333333333";
    const onlyOther = {
      flags: [
        {
          id: 9,
          key: "only-other",
          active: true,
          filters: { groups: [{ properties: [{ key: "id", operator: "exact", value: [OTHER], type: "person" }], rollout_percentage: 100 }] },
        },
      ],
    };
    posthogAnswer = () => Response.json(onlyOther);
    const res = await handler()(request({ body: { id: OTHER, distinct_id: OTHER, user_id: OTHER } }));
    expect((await res.json()).flags["only-other"]).toBe(false);
  });
});

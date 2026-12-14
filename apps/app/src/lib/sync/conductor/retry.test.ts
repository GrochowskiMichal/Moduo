import { afterEach, describe, expect, it, rs } from "@rstest/core";
// DP-1 (specs/data-plane.md AC4): one retry policy. A read the server refuses
// for good (a 4xx) is not retried: it shows on the sync card instead of looping.
// Transient failures (408, 429, 5xx, the network) back off exponentially with
// jitter, capped at 60 s, and wait at least as long as the server's Retry-After.
//
// Errors reach the app as PostgREST errors, which carry a code but no HTTP
// status, so the status comes from the error's own `status` when it has one,
// else from PostgREST's code table. A 401 is the exception among 4xx: an expired
// token is refreshed by supabase-js, so it is retried.

import {
  failureStatus,
  isPersistentRefusal,
  noteRetryAfter,
  resetRetryAfterForTests,
  RETRY_CAP_MS,
  RetryPolicy,
} from "./retry";

afterEach(() => {
  resetRetryAfterForTests();
  rs.useRealTimers();
});

const pg = (code: string, message = "refused") => Object.assign(new Error(message), { code });

describe("failureStatus", () => {
  it("reads the error's own status, else PostgREST's code", () => {
    expect(failureStatus({ status: 404 })).toBe(404);
    expect(failureStatus(pg("42501", "permission denied for table tasks"))).toBe(403);
    expect(failureStatus(pg("PGRST301"))).toBe(401);
    expect(failureStatus(pg("PGRST116"))).toBe(406);
    expect(failureStatus(pg("PGRST202"))).toBe(404);
    expect(failureStatus(pg("42P01"))).toBe(404);
    expect(failureStatus(pg("23505"))).toBe(409);
    expect(failureStatus(pg("P0001"))).toBe(400);
    expect(failureStatus(pg("22P02"))).toBe(400);
    expect(failureStatus(pg("PGRST003"))).toBe(504);
    expect(failureStatus(pg("PGRST002"))).toBe(503);
    expect(failureStatus(pg("57014"))).toBe(500);
    expect(failureStatus(pg("53300"))).toBe(503);
  });

  it("knows nothing about a network failure or a bare error", () => {
    expect(failureStatus(new TypeError("Failed to fetch"))).toBeNull();
    expect(failureStatus(new Error("boom"))).toBeNull();
    expect(failureStatus(undefined)).toBeNull();
    expect(failureStatus("nope")).toBeNull();
  });
});

describe("isPersistentRefusal", () => {
  it.each([
    ["a 403", { status: 403 }],
    ["a 404", { status: 404 }],
    ["a 400", { status: 400 }],
    ["RLS refusing a table (42501)", pg("42501")],
    ["a raised exception (P0001)", pg("P0001")],
    ["a missing function (PGRST202)", pg("PGRST202")],
  ])("%s is refused for good", (_name, error) => {
    expect(isPersistentRefusal(error)).toBe(true);
  });

  it.each([
    ["a 401 (the token is refreshed)", { status: 401 }],
    ["an expired JWT (PGRST301)", pg("PGRST301", "JWT expired")],
    ["a 408", { status: 408 }],
    ["a 429", { status: 429 }],
    ["a 500", { status: 500 }],
    ["a 503", { status: 503 }],
    ["a pool timeout (PGRST003)", pg("PGRST003")],
    ["a statement timeout (57014)", pg("57014")],
    ["a lost connection", new TypeError("Failed to fetch")],
    ["an error nobody can read", new Error("JWT expired")],
  ])("%s is worth another try", (_name, error) => {
    expect(isPersistentRefusal(error)).toBe(false);
  });
});

describe("RetryPolicy (DP-1, AC4)", () => {
  it("doesn't retry a 4xx", () => {
    const policy = new RetryPolicy({ baseMs: 1000 });
    expect(policy.next({ status: 403 })).toBeNull();
    expect(policy.next(pg("42501"))).toBeNull();
  });

  it("backs off exponentially with jitter, within [half, whole] of each step", () => {
    for (const r of [0, 0.25, 0.5, 0.9999]) {
      const policy = new RetryPolicy({ baseMs: 1000, random: () => r });
      for (let n = 0; n < 5; n += 1) {
        const step = 1000 * 2 ** n;
        const wait = policy.next({ status: 503 })!;
        expect(wait).toBeGreaterThanOrEqual(step / 2);
        expect(wait).toBeLessThanOrEqual(step);
      }
    }
  });

  it("jitter spreads the waits", () => {
    const low = new RetryPolicy({ baseMs: 1000, random: () => 0 });
    const high = new RetryPolicy({ baseMs: 1000, random: () => 0.9999 });
    low.next();
    high.next();
    expect(high.next()! - low.next()!).toBeGreaterThan(500);
  });

  it("is capped at 60 s", () => {
    expect(RETRY_CAP_MS).toBe(60_000);
    const policy = new RetryPolicy({ baseMs: 1000, random: () => 0.9999 });
    const waits = Array.from({ length: 20 }, () => policy.next(new TypeError("Failed to fetch"))!);
    expect(Math.max(...waits)).toBeLessThanOrEqual(60_000);
    expect(waits.at(-1)).toBeGreaterThanOrEqual(30_000);
  });

  it("starts over after reset", () => {
    const policy = new RetryPolicy({ baseMs: 1000, random: () => 0.9999 });
    for (let i = 0; i < 6; i += 1) policy.next();
    policy.reset();
    expect(policy.next()).toBeLessThanOrEqual(1000);
  });

  it("waits at least the server's Retry-After (seconds), until it passes", () => {
    rs.useFakeTimers();
    noteRetryAfter(new Response(null, { status: 429, headers: { "Retry-After": "10" } }));
    const policy = new RetryPolicy({ baseMs: 1000, random: () => 0 });
    expect(policy.next({ status: 429 })).toBeGreaterThanOrEqual(9900);
    rs.setSystemTime(Date.now() + 11_000);
    const fresh = new RetryPolicy({ baseMs: 1000, random: () => 0 });
    expect(fresh.next({ status: 429 })).toBeLessThanOrEqual(1000);
  });

  it("reads a Retry-After date too", () => {
    rs.useFakeTimers();
    const when = new Date(Date.now() + 20_000).toUTCString();
    noteRetryAfter(new Response(null, { status: 503, headers: { "Retry-After": when } }));
    const policy = new RetryPolicy({ baseMs: 1000, random: () => 0 });
    expect(policy.next({ status: 503 })).toBeGreaterThanOrEqual(18_000);
  });

  it("a Retry-After past the cap waits the cap", () => {
    noteRetryAfter(new Response(null, { status: 503, headers: { "Retry-After": "3600" } }));
    const policy = new RetryPolicy({ baseMs: 1000, random: () => 0 });
    const wait = policy.next({ status: 503 })!;
    expect(wait).toBeLessThanOrEqual(60_000);
    expect(wait).toBeGreaterThanOrEqual(59_000);
  });

  it("ignores a Retry-After it can't read, and on answers that aren't 429 or 503", () => {
    noteRetryAfter(new Response(null, { status: 429, headers: { "Retry-After": "soon" } }));
    noteRetryAfter(new Response(null, { status: 200, headers: { "Retry-After": "30" } }));
    const policy = new RetryPolicy({ baseMs: 1000, random: () => 0 });
    expect(policy.next({ status: 500 })).toBeLessThanOrEqual(1000);
  });
});

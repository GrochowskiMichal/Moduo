import { describe, expect, it } from "@rstest/core";

import { waitlistBumpEmailHash, waitlistBumpIpHash } from "../_shared/waitlist-bump.ts";
import {
  handleWaitlistBump,
  MAX_BODY_BYTES,
  type WaitlistBumpRpcArgs,
  type WaitlistBumpRpcResult,
} from "./handler.ts";

const SECRET = "sb_secret_test_key";
const APP = "https://app.moduo.app";

function deps(answer: WaitlistBumpRpcResult | (() => never) = { data: "first", error: null }) {
  const calls: WaitlistBumpRpcArgs[] = [];
  return {
    calls,
    deps: {
      secret: SECRET,
      rpc: async (args: WaitlistBumpRpcArgs) => {
        calls.push(args);
        return typeof answer === "function" ? answer() : answer;
      },
    },
  };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://x.supabase.co/functions/v1/waitlist-bump", {
    method: "POST",
    headers: { origin: APP, "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("waitlist-bump (AO-S3)", () => {
  it("answers first: true on the first bump and false on a later one (S6c, S6d)", async () => {
    const first = await handleWaitlistBump(post({ email: "tom@becker.studio" }), deps().deps);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ success: true, first: true });
    expect(first.headers.get("access-control-allow-origin")).toBe(APP);

    const later = await handleWaitlistBump(
      post({ email: "tom@becker.studio" }),
      deps({ data: "already", error: null }).deps,
    );
    expect(await later.json()).toEqual({ success: true, first: false });
  });

  it("sends the address normalized, with keyed hashes of it and of the caller's IP", async () => {
    const { calls, deps: d } = deps();
    await handleWaitlistBump(post({ email: "  Tom@Becker.Studio " }), d);

    expect(calls).toEqual([
      {
        p_email: "tom@becker.studio",
        p_email_hash: await waitlistBumpEmailHash(SECRET, "tom@becker.studio"),
        p_ip_hash: await waitlistBumpIpHash(SECRET, "203.0.113.9"),
      },
    ]);
    expect(calls[0]?.p_email_hash).toMatch(/^[0-9a-f]{64}$/);
    // Keyed: another secret gives another hash; the address never appears in it.
    expect(await waitlistBumpEmailHash("other", "tom@becker.studio")).not.toBe(calls[0]?.p_email_hash);
    expect(calls[0]?.p_ip_hash).not.toBe(calls[0]?.p_email_hash);
  });

  it("hashes the same address the same way whatever its case or spaces (delete-account relies on it)", async () => {
    expect(await waitlistBumpEmailHash(SECRET, " TOM@becker.studio")).toBe(
      await waitlistBumpEmailHash(SECRET, "tom@becker.studio"),
    );
  });

  it("refuses an origin outside the waitlist allowlist, and no origin, before reading the body", async () => {
    for (const origin of ["https://evil.example", ""]) {
      const { calls, deps: d } = deps();
      const res = await handleWaitlistBump(post({ email: "tom@becker.studio" }, { origin }), d);
      expect(res.status).toBe(403);
      expect(calls).toHaveLength(0);
    }
  });

  it("lets the landing in too: the same shared allowlist as waitlist-join", async () => {
    const res = await handleWaitlistBump(
      post({ email: "tom@becker.studio" }, { origin: "https://moduo.app" }),
      deps().deps,
    );
    expect(res.status).toBe(200);
  });

  it("answers the preflight and refuses other methods", async () => {
    const preflight = await handleWaitlistBump(
      new Request("https://x/functions/v1/waitlist-bump", { method: "OPTIONS", headers: { origin: APP } }),
      deps().deps,
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-headers")).toBe("content-type");

    const get = await handleWaitlistBump(
      new Request("https://x/functions/v1/waitlist-bump", { method: "GET", headers: { origin: APP } }),
      deps().deps,
    );
    expect(get.status).toBe(405);
  });

  it("caps the body and rejects a bad address without calling the database", async () => {
    for (const [body, status] of [
      [JSON.stringify({ email: `${"a".repeat(MAX_BODY_BYTES)}@x.io` }), 413],
      ["not json", 400],
      [{ email: "not an address" }, 400],
      [{}, 400],
    ] as const) {
      const { calls, deps: d } = deps();
      const res = await handleWaitlistBump(post(body), d);
      expect([body, res.status]).toEqual([body, status]);
      expect(calls).toHaveLength(0);
    }
  });

  it("refuses a declared oversize body before reading it", async () => {
    const { calls, deps: d } = deps();
    const req = post({ email: "tom@becker.studio" }, { "content-length": String(MAX_BODY_BYTES + 1) });
    const res = await handleWaitlistBump(req, d);
    expect(res.status).toBe(413);
    expect(req.bodyUsed).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("maps the database's answers: rate_limited → 429, invalid input → 400, anything else → 500", async () => {
    const limited = await handleWaitlistBump(
      post({ email: "tom@becker.studio" }),
      deps({ data: "rate_limited", error: null }).deps,
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("3600");

    const invalid = await handleWaitlistBump(
      post({ email: "tom@becker.studio" }),
      deps({ data: null, error: { code: "22023", message: "invalid_email" } }).deps,
    );
    expect(invalid.status).toBe(400);

    for (const answer of [
      { data: null, error: { code: "42883", message: "function does not exist" } },
      { data: "ok", error: null },
    ]) {
      const res = await handleWaitlistBump(post({ email: "tom@becker.studio" }), deps(answer).deps);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "server_error" });
    }

    const thrown = await handleWaitlistBump(
      post({ email: "tom@becker.studio" }),
      deps(() => {
        throw new Error("network");
      }).deps,
    );
    expect(thrown.status).toBe(500);
  });
});

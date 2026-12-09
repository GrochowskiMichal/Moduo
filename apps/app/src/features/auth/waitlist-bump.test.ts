import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";

import { resetPublicConfigForTests } from "@/lib/public-config";

import { bumpWaitlist } from "./waitlist-bump";

beforeEach(() => {
  rs.stubEnv("PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  resetPublicConfigForTests();
});

afterEach(() => {
  rs.unstubAllEnvs();
  resetPublicConfigForTests();
});

function fakeFetch(response: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return response();
  }) as typeof fetch;
  return { calls, impl };
}

describe("bumpWaitlist (AO-S3, S6b)", () => {
  it("fails without calling anything on a build with no Supabase project", async () => {
    rs.stubEnv("PUBLIC_SUPABASE_URL", "");
    resetPublicConfigForTests();
    const { calls, impl } = fakeFetch(() => Response.json({ success: true, first: true }));
    expect(await bumpWaitlist("tom@becker.studio", impl)).toBe("failed");
    expect(calls).toHaveLength(0);
  });

  it("posts only the normalized address to waitlist-bump", async () => {
    const { calls, impl } = fakeFetch(() => Response.json({ success: true, first: true }));
    expect(await bumpWaitlist(" Tom@Becker.Studio ", impl)).toBe("first");

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://example.supabase.co/functions/v1/waitlist-bump");
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ email: "tom@becker.studio" });
  });

  it("reads an earlier bump as already (S6d)", async () => {
    const { impl } = fakeFetch(() => Response.json({ success: true, first: false }));
    expect(await bumpWaitlist("tom@becker.studio", impl)).toBe("already");
  });

  it("fails on a refusal, an unexpected answer or no network", async () => {
    for (const response of [
      () => Response.json({ error: "rate_limited" }, { status: 429 }),
      () => Response.json({ error: "invalid_email" }, { status: 400 }),
      () => new Response("Forbidden", { status: 403 }),
      () => new Response("not json", { status: 200 }),
      () => Response.json({ success: true }),
      () => Response.json({ success: true, first: "yes" }),
      () => Promise.reject(new TypeError("Failed to fetch")),
    ]) {
      expect(await bumpWaitlist("tom@becker.studio", fakeFetch(response).impl)).toBe("failed");
    }
  });
});

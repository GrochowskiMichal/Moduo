import { describe, expect, it } from "@rstest/core";

import { joinWaitlist } from "./waitlist-join";

function fakeFetch(response: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return response();
  }) as typeof fetch;
  return { calls, impl };
}

describe("joinWaitlist (AO-2, S5)", () => {
  it("posts the address with the app's source, the empty honeypot and the time on screen", async () => {
    const { calls, impl } = fakeFetch(() => Response.json({ success: true }));
    expect(await joinWaitlist(" Tom@Becker.Studio ", 4321.4, impl)).toBe("joined");

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toMatch(/\/functions\/v1\/waitlist-join$/);
    expect(calls[0]?.init.method).toBe("POST");
    // Only content-type: waitlist-join's preflight allows nothing else.
    expect(calls[0]?.init.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      email: "tom@becker.studio",
      source: "app",
      website: "",
      elapsedMs: 4321,
    });
  });

  it("fails on a refusal, an unexpected answer or no network", async () => {
    for (const response of [
      () => Response.json({ error: "rate_limited" }, { status: 429 }),
      () => Response.json({ error: "invalid_email" }, { status: 400 }),
      () => new Response("Forbidden", { status: 403 }),
      () => new Response("not json", { status: 200 }),
      () => Promise.reject(new TypeError("Failed to fetch")),
    ]) {
      expect(await joinWaitlist("tom@becker.studio", 5000, fakeFetch(response).impl)).toBe(
        "failed",
      );
    }
  });
});

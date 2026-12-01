import { afterEach, describe, expect, it, rs } from "@rstest/core";

rs.mock("../../lib/runtime.web.client", () => ({ SUPABASE_URL: "https://sb.test" }));

import { ensureTrial } from "./checkout";

const realFetch = globalThis.fetch;

function stubFetch(impl: () => Promise<Response>) {
  const fn = rs.fn(impl);
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("ensureTrial (EB-3 AC6)", () => {
  it("ensureTrial reports a failed start", async () => {
    stubFetch(() => Promise.resolve(new Response("boom", { status: 500 })));
    expect(await ensureTrial("tok")).toBe(false);

    stubFetch(() => Promise.resolve(new Response("bad gateway", { status: 502 })));
    expect(await ensureTrial("tok")).toBe(false);

    stubFetch(() => Promise.resolve(new Response("nope", { status: 401 })));
    expect(await ensureTrial("tok")).toBe(false);

    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await ensureTrial("tok")).toBe(false);
  });

  it("a 2xx counts as done, including started: false", async () => {
    const fetchFn = stubFetch(() =>
      Promise.resolve(Response.json({ started: false, reason: "founder" }, { status: 200 })),
    );
    expect(await ensureTrial("tok")).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sb.test/functions/v1/start-trial");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");

    stubFetch(() => Promise.resolve(Response.json({ started: true }, { status: 200 })));
    expect(await ensureTrial("tok")).toBe(true);
  });

  it("without a token it asks nothing and reports not done", async () => {
    const fetchFn = stubFetch(() => Promise.resolve(new Response(null, { status: 200 })));
    expect(await ensureTrial(null)).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

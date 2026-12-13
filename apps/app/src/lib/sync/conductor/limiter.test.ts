import { afterEach, describe, expect, it, rs } from "@rstest/core";
// DP-1 (specs/data-plane.md AC3): one client never has more than 4 REST
// requests in flight, and writes go before queued reads. The limiter wraps the
// client's fetch (lib/runtime.web.client.ts), so every caller is covered with
// no opt-in. Only PostgREST (`/rest/v1/`) is limited: auth, functions and
// storage pass straight through. An op is an `*_op_*` RPC or a non-GET table
// write; any other RPC is a read.

import { limitRest, REST_SLOTS, restPriority } from "./limiter";
import { resetRetryAfterForTests, RetryPolicy } from "./retry";

const API = "https://example.supabase.co";
const read = (table = "tasks") => `${API}/rest/v1/${table}?select=*&workspace_id=eq.w1`;

type Pending = { url: string; method: string; answer: (res?: Response) => void; fail: () => void };

function fakeServer() {
  const pending: Pending[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const started: string[] = [];
  const base = rs.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    started.push(`${method} ${new URL(url).pathname}`);
    return new Promise<Response>((resolve, reject) => {
      pending.push({
        url,
        method,
        answer: (res = new Response("[]", { status: 200 })) => {
          inFlight -= 1;
          resolve(res);
        },
        fail: () => {
          inFlight -= 1;
          reject(new TypeError("Failed to fetch"));
        },
      });
    });
  });
  return {
    base,
    pending,
    started,
    inFlight: () => inFlight,
    maxInFlight: () => maxInFlight,
    /** Answer the oldest request still waiting for its answer. */
    answerOldest: (res?: Response) => {
      const next = pending.find((p) => !(p as { done?: boolean }).done);
      if (!next) throw new Error("nothing in flight");
      (next as { done?: boolean }).done = true;
      next.answer(res);
    },
  };
}

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

afterEach(() => {
  resetRetryAfterForTests();
});

describe("restPriority", () => {
  it("reads, ops and what isn't PostgREST", () => {
    expect(REST_SLOTS).toBe(4);
    expect(restPriority("GET", read())).toBe("read");
    expect(restPriority(undefined, read())).toBe("read");
    expect(restPriority("HEAD", read())).toBe("read");
    expect(restPriority("POST", `${API}/rest/v1/rpc/tasks_op_update`)).toBe("op");
    expect(restPriority("POST", `${API}/rest/v1/rpc/chat_op_send`)).toBe("op");
    expect(restPriority("PATCH", `${API}/rest/v1/tasks?id=eq.1`)).toBe("op");
    expect(restPriority("POST", `${API}/rest/v1/tasks`)).toBe("op");
    expect(restPriority("DELETE", `${API}/rest/v1/task_queue?id=eq.1`)).toBe("op");
    // A read through an RPC is a read.
    expect(restPriority("POST", `${API}/rest/v1/rpc/chat_now`)).toBe("read");
    expect(restPriority("GET", `${API}/rest/v1/rpc/notes_list`)).toBe("read");
    // Not PostgREST: not limited.
    expect(restPriority("GET", `${API}/auth/v1/user`)).toBeNull();
    expect(restPriority("POST", `${API}/functions/v1/send-email`)).toBeNull();
    expect(restPriority("GET", `${API}/storage/v1/object/sign/x`)).toBeNull();
  });
});

describe("the REST limiter (DP-1, AC3)", () => {
  it("never more than 4 requests in flight", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    const all = Array.from({ length: 10 }, (_, i) => f(read(`t${i}`)));
    await flush();
    expect(server.base).toHaveBeenCalledTimes(4);
    for (let i = 0; i < 10; i += 1) {
      server.answerOldest();
      await flush();
      expect(server.inFlight()).toBeLessThanOrEqual(4);
    }
    const answers = await Promise.all(all);
    expect(answers.every((r) => r.status === 200)).toBe(true);
    expect(server.base).toHaveBeenCalledTimes(10);
    expect(server.maxInFlight()).toBe(4);
  });

  it("ops jump the read queue", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    const reads = Array.from({ length: 7 }, (_, i) => f(read(`r${i}`)));
    await flush();
    const op = f(`${API}/rest/v1/rpc/tasks_op_update`, { method: "POST", body: "{}" });
    const write = f(`${API}/rest/v1/tasks?id=eq.1`, { method: "PATCH", body: "{}" });
    await flush();
    expect(server.started.length).toBe(4);
    server.answerOldest();
    await flush();
    server.answerOldest();
    await flush();
    // The two freed slots went to the op and the write, not the waiting reads.
    expect(server.started.slice(4)).toEqual([
      "POST /rest/v1/rpc/tasks_op_update",
      "PATCH /rest/v1/tasks",
    ]);
    while (server.pending.some((p) => !(p as { done?: boolean }).done)) {
      server.answerOldest();
      await flush();
    }
    await Promise.all([...reads, op, write]);
    expect(server.maxInFlight()).toBe(4);
  });

  it("ops keep their own order", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    for (let i = 0; i < 4; i += 1) void f(read(`r${i}`));
    await flush();
    void f(`${API}/rest/v1/rpc/tasks_op_create`, { method: "POST" });
    void f(`${API}/rest/v1/rpc/tasks_op_update`, { method: "POST" });
    void f(`${API}/rest/v1/rpc/tasks_op_delete`, { method: "POST" });
    await flush();
    for (let i = 0; i < 3; i += 1) {
      server.answerOldest();
      await flush();
    }
    expect(server.started.slice(4)).toEqual([
      "POST /rest/v1/rpc/tasks_op_create",
      "POST /rest/v1/rpc/tasks_op_update",
      "POST /rest/v1/rpc/tasks_op_delete",
    ]);
  });

  it("auth, functions and storage pass straight through, even when the slots are full", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    for (let i = 0; i < 6; i += 1) void f(read(`r${i}`));
    void f(`${API}/auth/v1/user`);
    void f(`${API}/functions/v1/send-email`, { method: "POST" });
    void f(`${API}/storage/v1/object/sign/files/a`, { method: "POST" });
    await flush();
    expect(server.base).toHaveBeenCalledTimes(7);
  });

  it("a request that fails frees its slot", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    const first = Array.from({ length: 4 }, (_, i) => f(read(`r${i}`)));
    const fifth = f(read("r4"));
    await flush();
    expect(server.base).toHaveBeenCalledTimes(4);
    server.pending[0]!.fail();
    (server.pending[0] as { done?: boolean }).done = true;
    await expect(first[0]).rejects.toThrow("Failed to fetch");
    await flush();
    expect(server.base).toHaveBeenCalledTimes(5);
    while (server.pending.some((p) => !(p as { done?: boolean }).done)) {
      server.answerOldest();
      await flush();
    }
    await fifth;
  });

  it("a request aborted while it waits never goes out", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    for (let i = 0; i < 4; i += 1) void f(read(`r${i}`));
    const ctl = new AbortController();
    const waiting = f(read("aborted"), { signal: ctl.signal });
    await flush();
    ctl.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    for (let i = 0; i < 4; i += 1) {
      server.answerOldest();
      await flush();
    }
    expect(server.started.some((s) => s.includes("aborted"))).toBe(false);
    expect(server.base).toHaveBeenCalledTimes(4);
  });

  it("a request whose signal is already aborted never goes out", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    const ctl = new AbortController();
    ctl.abort();
    await expect(f(read(), { signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(server.base).not.toHaveBeenCalled();
  });

  it("takes a Request object too", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    for (let i = 0; i < 5; i += 1) void f(new Request(read(`r${i}`)));
    await flush();
    expect(server.base).toHaveBeenCalledTimes(4);
  });

  it("a server's Retry-After reaches the retry policy", async () => {
    const server = fakeServer();
    const f = limitRest(server.base);
    const busy = f(read());
    await flush();
    server.answerOldest(new Response("{}", { status: 429, headers: { "Retry-After": "7" } }));
    expect((await busy).status).toBe(429);
    const policy = new RetryPolicy({ baseMs: 1000, random: () => 0 });
    expect(policy.next({ status: 429 })).toBeGreaterThanOrEqual(6900);
  });
});

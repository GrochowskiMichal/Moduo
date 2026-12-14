import { describe, expect, it } from "@rstest/core";

import {
  type CloudCandidate,
  CLOUD_DEBOUNCE_MS,
  PRESENCE_WINDOW_MS,
  type WakeDeps,
  handleWakeRequest,
  planCloud,
  runCloudFallback,
} from "./handler.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const SECRET = "c".repeat(64);
const ago = (ms: number) => new Date(NOW - ms).toISOString();

function candidate(over: Partial<CloudCandidate> = {}): CloudCandidate {
  return {
    di_id: "di-1",
    principal_id: "user-1",
    person_name: "Mike",
    di_name: "Kestrel",
    last_seen_at: ago(10 * 60_000),
    has_trigger: true,
    url: "https://api.anthropic.com/v1/claude_code/routines/trig_1/fire",
    token_ciphertext: "cipher",
    daily_budget: 10,
    used_today: 0,
    last_called_at: null,
    wakes: [
      {
        id: "w-1",
        thread_root_id: "t-1",
        reason: "mention",
        messages: [{ message_id: "m-1", body: "@Kestrel when is the review?" }],
        offline_noted: false,
      },
    ],
    ...over,
  };
}

type Calls = {
  claimed: string[][];
  released: string[][];
  noted: { ids: string[]; text: string }[];
  posts: { url: string; token: string; body: string }[];
};

function deps(cands: CloudCandidate[], status = 200, claimOk = true) {
  const calls: Calls = { claimed: [], released: [], noted: [], posts: [] };
  const value: WakeDeps = {
    now: () => NOW,
    pending: async () => cands,
    decrypt: async (cipher, userId) => `token-of-${userId}-${cipher}`,
    claim: async (_di, ids) => {
      calls.claimed.push(ids);
      return claimOk;
    },
    release: async (_di, ids) => {
      calls.released.push(ids);
    },
    noteOffline: async (ids, text) => {
      calls.noted.push({ ids, text });
    },
    fire: async (url, token, body) => {
      calls.posts.push({ url, token, body });
      return status;
    },
  };
  return { value, calls };
}

describe("anw-wake cloud fallback", () => {
  it("calls the routine only when no runner is online, once per 15 min, within budget", async () => {
    // No runner seen for 2+ minutes, trigger saved, budget left: the routine is called once.
    const off = deps([candidate()]);
    const summary = await runCloudFallback(off.value);
    expect(off.calls.claimed).toEqual([["w-1"]]);
    expect(off.calls.posts).toHaveLength(1);
    expect(off.calls.posts[0].url).toBe("https://api.anthropic.com/v1/claude_code/routines/trig_1/fire");
    expect(off.calls.posts[0].token).toBe("token-of-user-1-cipher");
    expect(off.calls.posts[0].body).toContain("when is the review?");
    // CREW-2: the routine is told which agent it is, by its stored name.
    expect(off.calls.posts[0].body).toContain("You are Kestrel, Mike's agent in Moduo.");
    expect(off.calls.posts[0].body).not.toContain("D.I.");
    expect(off.calls.released).toEqual([]);
    expect(summary.called).toBe(1);

    // A runner seen within 2 minutes: nothing is called, nothing is said.
    const on = deps([candidate({ last_seen_at: ago(PRESENCE_WINDOW_MS - 5_000) })]);
    await runCloudFallback(on.value);
    expect(on.calls.posts).toEqual([]);
    expect(on.calls.claimed).toEqual([]);
    expect(on.calls.noted).toEqual([]);

    // Called less than 15 minutes ago: waits for the debounce, no line.
    const recent = deps([candidate({ last_called_at: ago(CLOUD_DEBOUNCE_MS - 60_000) })]);
    await runCloudFallback(recent.value);
    expect(recent.calls.posts).toEqual([]);
    expect(recent.calls.noted).toEqual([]);
    // 15 minutes on, it may run again.
    const later = deps([candidate({ last_called_at: ago(CLOUD_DEBOUNCE_MS) })]);
    await runCloudFallback(later.value);
    expect(later.calls.posts).toHaveLength(1);

    // Budget used up: no call, the thread says so once, the wake waits.
    const spent = deps([candidate({ used_today: 10, daily_budget: 10 })]);
    await runCloudFallback(spent.value);
    expect(spent.calls.posts).toEqual([]);
    expect(spent.calls.claimed).toEqual([]);
    expect(spent.calls.noted).toHaveLength(1);
    expect(spent.calls.noted[0].ids).toEqual(["w-1"]);
    expect(spent.calls.noted[0].text).toBe(
      "Kestrel is offline; it will answer when Mike's computer is on",
    );
    const spentAgain = deps([
      candidate({ used_today: 10, wakes: [{ ...candidate().wakes[0], offline_noted: true }] }),
    ]);
    await runCloudFallback(spentAgain.value);
    expect(spentAgain.calls.noted).toEqual([]);

    // No trigger saved: the thread says the D.I. is offline, once, and the wake waits.
    const none = deps([candidate({ has_trigger: false, url: null, token_ciphertext: null })]);
    await runCloudFallback(none.value);
    expect(none.calls.posts).toEqual([]);
    expect(none.calls.noted).toHaveLength(1);
    expect(none.calls.noted[0].text).toBe(
      "Kestrel is offline; it will answer when Mike's computer is on",
    );

    // Any non-2xx: fallback unavailable, the wakes go back to the runner.
    for (const status of [301, 404, 429, 500]) {
      const bad = deps([candidate()], status);
      const result = await runCloudFallback(bad.value);
      expect(bad.calls.released).toEqual([["w-1"]]);
      expect(result.unavailable).toBe(1);
    }

    // Another tick already claimed (debounce or budget re-checked in the database): no call.
    const lost = deps([candidate()], 200, false);
    await runCloudFallback(lost.value);
    expect(lost.calls.posts).toEqual([]);
  });

  it("gathers every pending wake of the D.I. into one call", async () => {
    const two = candidate({
      wakes: [
        candidate().wakes[0],
        { id: "w-2", thread_root_id: "t-2", reason: "request", messages: [{ message_id: "m-2", body: "second ask" }], offline_noted: false },
      ],
    });
    const d = deps([two]);
    await runCloudFallback(d.value);
    expect(d.calls.claimed).toEqual([["w-1", "w-2"]]);
    expect(d.calls.posts).toHaveLength(1);
    expect(d.calls.posts[0].body).toContain("second ask");
  });

  it("never posts to a trigger URL outside the routine API", () => {
    const plan = planCloud(candidate({ url: "https://evil.example/fire" }), NOW);
    expect(plan.kind).not.toBe("call");
  });

  it("only the database's cron gets in", async () => {
    const d = deps([candidate()]);
    const authorize = async (s: string) => s === SECRET;
    expect((await handleWakeRequest({ method: "GET", secret: SECRET }, { ...d.value, authorize })).status).toBe(405);
    expect((await handleWakeRequest({ method: "POST", secret: null }, { ...d.value, authorize })).status).toBe(401);
    expect((await handleWakeRequest({ method: "POST", secret: "d".repeat(64) }, { ...d.value, authorize })).status).toBe(401);
    expect(d.calls.posts).toEqual([]);
    const ok = await handleWakeRequest({ method: "POST", secret: SECRET }, { ...d.value, authorize });
    expect(ok.status).toBe(200);
    expect(d.calls.posts).toHaveLength(1);
  });
});

// Contract tests for ND-9 (specs/native-distribution.md, AC10): the health gate. Every 30 minutes
// native-health.yml asks PostHog how the newest build of each channel starts; a crash-free rate
// under the threshold, over enough attempts to mean something, pauses that channel's native
// rollout (KV native:<channel>) on its own, with no approval, and opens a GitHub issue saying it
// paused or why the pause failed. It only ever pauses, never resumes.

import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

import {
  attempts,
  checkChannels,
  type Counts,
  crashFreeRate,
  decide,
  healthQuery,
  issueBody,
  issueTitle,
  MIN_ATTEMPTS,
  parseCounts,
  queryUrl,
  THRESHOLD,
} from "./native-health";

const counts = (launches: number, panics = 0, uncleanExits = 0): Counts => ({
  launches,
  panics,
  uncleanExits,
});

describe("the rule", () => {
  it("is the spec's: under 97% over at least 20 attempts", () => {
    expect(THRESHOLD).toBe(0.97);
    expect(MIN_ATTEMPTS).toBe(20);
  });

  it("counts attempts as launches plus the crashes that had no launch", () => {
    expect(attempts(counts(100, 2, 1))).toBe(100);
    expect(attempts(counts(0, 0, 20))).toBe(20);
    expect(attempts(counts(5, 10, 5))).toBe(15);
    expect(attempts(counts(0))).toBe(0);
  });

  it("a healthy build's rate is unchanged", () => {
    // While crashes don't outnumber launches, the rate is 1 − crashes / launches, as before.
    for (const [l, p, u] of [
      [100, 2, 1],
      [100, 0, 0],
      [40, 1, 0],
      [20, 10, 10],
    ] as const) {
      expect(crashFreeRate(counts(l, p, u))).toBeCloseTo(1 - (p + u) / l);
    }
  });

  it("a build that crashes before its window pauses after 20 attempts", () => {
    // Every start crashes before the first window: no native_launch at all.
    expect(decide({ build: 7, counts: counts(0, 0, 19), config: null }).action).toBe("none");
    expect(decide({ build: 7, counts: counts(0, 0, 20), config: null }).action).toBe("pause");
    expect(decide({ build: 7, counts: counts(0, 12, 8), config: null }).action).toBe("pause");
    expect(crashFreeRate(counts(0, 0, 20))).toBe(0);
  });

  it("counts panics and unclean exits as crashed launches", () => {
    expect(crashFreeRate(counts(100, 2, 1))).toBeCloseTo(0.97);
    expect(crashFreeRate(counts(10, 0, 0))).toBe(1);
    // A crash before the first window has no launch of its own: never below 0.
    expect(crashFreeRate(counts(1, 3, 3))).toBe(0);
    expect(crashFreeRate(counts(0))).toBeNull();
  });

  it("pauses under the threshold with enough launches", () => {
    const d = decide({ build: 1797091231, counts: counts(40, 1, 1), config: null });
    expect(d.action).toBe("pause");
    if (d.action !== "pause") throw new Error("unreachable");
    expect(JSON.parse(d.value)).toEqual({ rollout: 100, paused: true });
  });

  it("keeps the channel's rollout share when it pauses", () => {
    const d = decide({
      build: 7,
      counts: counts(20, 1, 0),
      config: '{"rollout":25,"paused":false}',
    });
    expect(d.action).toBe("pause");
    if (d.action !== "pause") throw new Error("unreachable");
    expect(JSON.parse(d.value)).toEqual({ rollout: 25, paused: true });
  });

  it("leaves a healthy build alone, even at exactly the threshold", () => {
    expect(decide({ build: 7, counts: counts(100, 3, 0), config: null }).action).toBe("none");
    expect(decide({ build: 7, counts: counts(500), config: null }).action).toBe("none");
  });

  it("never pauses under 20 attempts", () => {
    for (const [l, p, u] of [
      [0, 0, 0],
      [1, 1, 0],
      [5, 3, 2],
      [19, 19, 0],
      [10, 9, 9],
      [0, 10, 9],
    ] as const) {
      const d = decide({ build: 7, counts: counts(l, p, u), config: null });
      expect(d.action).toBe("none");
    }
    expect(decide({ build: 7, counts: counts(MIN_ATTEMPTS, 20, 0), config: null }).action).toBe(
      "pause",
    );
  });

  it("a paused channel isn't paused twice", () => {
    for (const config of ['{"rollout":100,"paused":true}', '{"paused":true}']) {
      const d = decide({ build: 7, counts: counts(50, 50, 0), config });
      expect(d.action).not.toBe("pause");
      // It still reports the bad build (an issue), without writing the channel's settings.
      expect(d.action).toBe("report");
    }
  });

  it("never resumes: no decision ever writes paused false", () => {
    const configs = [null, '{"rollout":0,"paused":false}', '{"paused":true}', "not json", "[]"];
    const all = [counts(0), counts(19, 19), counts(20), counts(20, 1), counts(1000, 500, 500)];
    for (const config of configs) {
      for (const c of all) {
        const d = decide({ build: 7, counts: c, config });
        if (d.action === "pause") expect(JSON.parse(d.value).paused).toBe(true);
      }
    }
  });

  it("an unreadable channel setting is treated as paused already (the server does the same)", () => {
    expect(decide({ build: 7, counts: counts(50, 50), config: "not json" }).action).toBe("report");
  });

  it("does nothing for a channel with no published build", () => {
    expect(decide({ build: null, counts: counts(50, 50), config: null }).action).toBe("none");
  });
});

describe("the PostHog query", () => {
  it("counts events, not people: the health events are personless", () => {
    const q = healthQuery("staging", 1797091231);
    expect(q).toMatch(/\bcount(If)?\(/);
    expect(q).not.toMatch(/person|\$user_id|\$device_id|\$session_id/i);
  });

  it("counts panics once per install: unique only over the install id", () => {
    // The app sets each event's distinct_id to its random install id (crates/health report.rs),
    // never a person: it is the one id a unique count may use.
    const q = healthQuery("staging", 1797091231);
    expect(q).toMatch(/uniqIf\(distinct_id, event = '\$exception'/);
    for (const m of q.matchAll(/uniq\w*\(([^,)]+)/g)) expect(m[1]).toBe("distinct_id");
    expect(q).toMatch(/countIf\(event = 'native_launch'/);
  });

  it("asks about the build's launches, posthog-rs panics and unclean exits in the last 24 h", () => {
    const q = healthQuery("production", 42);
    expect(q).toContain("'native_launch'");
    expect(q).toContain("'native_unclean_exit'");
    expect(q).toContain("'$exception'");
    expect(q).toContain("'posthog-rs'");
    expect(q).toContain("'production'");
    expect(q).toMatch(/INTERVAL 24 HOUR/);
    // An unclean exit is sent by the next launch, which may be a newer build: it counts against
    // the build that crashed.
    expect(q).toContain("crashed_build");
  });

  it("refuses a channel or build that isn't one", () => {
    expect(() => healthQuery("staging' OR 1=1 --", 1)).toThrow();
    expect(() => healthQuery("staging", 1.5)).toThrow();
    expect(() => healthQuery("staging", -1)).toThrow();
  });

  it("reads the counts from the query API's answer", () => {
    expect(
      parseCounts({ columns: ["launches", "panics", "unclean_exits"], results: [[40, 2, 1]] }),
    ).toEqual(counts(40, 2, 1));
    expect(() => parseCounts({ results: [] })).toThrow();
    expect(() => parseCounts({ error: "forbidden" })).toThrow();
  });
});

describe("checking every channel", () => {
  it("reports each channel whose newest build is unhealthy, skipping one already reported", async () => {
    const asked: Array<[string, number]> = [];
    const reports = await checkChannels({
      channels: ["staging", "production"],
      currentBuild: async (channel) => (channel === "staging" ? 100 : 200),
      counts: async (channel, build) => {
        asked.push([channel, build]);
        return counts(50, 10, 0);
      },
      openIssues: [issueTitle("production", 200)],
    });
    expect(asked).toEqual([
      ["staging", 100],
      ["production", 200],
    ]);
    expect(reports.map((r) => [r.channel, r.build])).toEqual([["staging", 100]]);
    expect(reports[0]!.counts).toEqual(counts(50, 10, 0));
  });

  it("skips a channel with nothing published and a healthy one", async () => {
    const reports = await checkChannels({
      channels: ["staging", "production"],
      currentBuild: async (channel) => (channel === "staging" ? null : 200),
      counts: async () => counts(50, 0, 0),
      openIssues: [],
    });
    expect(reports).toEqual([]);
  });

  it("says in the issue what the pause did: paused, already paused, or why it failed", () => {
    const r = { channel: "staging", build: 7, counts: counts(0, 0, 20), rate: 0 };
    const value = '{"rollout":100,"paused":true}';
    const paused = issueBody(r, { kind: "paused", value });
    expect(paused).toMatch(/\*\*paused\*\*/);
    expect(paused).toContain("native:staging");
    expect(paused).toContain(value);
    expect(issueBody(r, { kind: "already" })).toMatch(/already paused/);
    const failed = issueBody(r, { kind: "failed", reason: "the token is not set" });
    expect(failed).toMatch(/Pause failed:\*\* the token is not set/);
    for (const body of [paused, failed]) expect(body).not.toMatch(/approval/i);
  });

  it("names the channel and the build in the issue title", () => {
    expect(issueTitle("staging", 1797091231)).toContain("staging");
    expect(issueTitle("staging", 1797091231)).toContain("1797091231");
    expect(issueTitle("staging", 1)).not.toBe(issueTitle("production", 1));
  });
});

describe("native-health.yml", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  const raw = fs.readFileSync(path.join(root, ".github/workflows/native-health.yml"), "utf8");
  const code = raw
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n");
  const jobs = code.split(/\njobs:\n/)[1] ?? "";
  const job = (name: string) => {
    const start = jobs.search(new RegExp(`^  ${name}:\\s*$`, "m"));
    if (start < 0) return "";
    const rest = jobs.slice(start);
    const next = rest.slice(1).search(/^  [A-Za-z0-9_-]+:\s*$/m);
    return next < 0 ? rest : rest.slice(0, next + 1);
  };

  it("runs every 30 minutes and by hand", () => {
    expect(code).toMatch(/cron: "\*\/30 \* \* \* \*"/);
    expect(code).toMatch(/workflow_dispatch:/);
  });

  it("decides with native-health.ts and writes native:<channel> only from native-health", () => {
    expect(job("check")).toMatch(/bun scripts\/release\/native-health\.ts check\b/);
    expect(job("check")).not.toMatch(/-X PUT/);
    const pause = job("pause");
    expect(pause).toMatch(/environment: native-health/);
    expect(pause).toMatch(/needs: check/);
    expect(pause).toMatch(/bun scripts\/release\/native-health\.ts plan\b/);
    expect(pause).toMatch(/KEY="native%3A\$CHANNEL"/);
    expect(pause).toMatch(/storage\/kv\/namespaces\/\$UPDATE_CONFIG_KV_ID\/values/);
    expect(pause).toMatch(/curl -fsS[^\n]*-X PUT[^\n]*--data-binary "\$WRITE" "\$API\/\$KEY"/);
  });

  it("pauses with no approval, through the KV API alone (the token can do nothing else)", () => {
    expect(code).not.toMatch(/cloudflare-deploy/);
    expect(code).not.toMatch(/wrangler/);
    expect(code).not.toMatch(/CLOUDFLARE_API_TOKEN/);
  });

  it("opens the issue whatever the pause did, and warns rather than fails without the token", () => {
    const pause = job("pause");
    expect(pause).toMatch(
      /bun scripts\/release\/native-health\.ts issue --report "\$REPORT" --outcome/,
    );
    expect(pause).toMatch(/gh issue create/);
    expect(job("check")).not.toMatch(/gh issue create/);
    expect(pause).toMatch(/if \[ -z "\$TOKEN" \][^\n]*\n[^\n]*\n\s*echo "::warning::/);
  });

  it("only the pause job sees the KV token, only the check job the PostHog key", () => {
    expect(job("check")).not.toMatch(/NATIVE_HEALTH_KV_TOKEN/);
    expect(job("pause")).toMatch(/TOKEN: \$\{\{ secrets\.NATIVE_HEALTH_KV_TOKEN \}\}/);
    expect(job("pause")).not.toMatch(/HOG_PERSONAL_API_KEY/);
    expect(job("check")).toMatch(/HOG_PERSONAL_API_KEY/);
  });

  it("writes only what the plan says: never a paused false of its own", () => {
    expect(code).not.toMatch(/paused["']?\s*:\s*false/);
    expect(code).not.toMatch(/--argjson p/);
    expect(job("pause")).toMatch(/--data-binary "\$WRITE"/);
    expect(job("pause").match(/-X PUT/g)).toHaveLength(1);
  });

  it("trusts only issues this workflow opened when it skips a reported build", () => {
    expect(job("check")).toMatch(/gh issue list[^\n]*\n?[^\n]*--author app\/github-actions/);
  });

  it("gives issues: write to the pause job alone", () => {
    expect(code).toMatch(/^permissions:\n {2}contents: read\n(?! )/m);
    expect(job("pause")).toMatch(/issues: write/);
    expect(job("check")).not.toMatch(/issues: write/);
  });
});

describe("queryUrl", () => {
  it("sends the key only to PostHog's cloud over https", () => {
    expect(queryUrl("https://eu.posthog.com", "295242")).toBe(
      "https://eu.posthog.com/api/projects/295242/query/",
    );
    expect(queryUrl("https://us.posthog.com/", "1")).toBe(
      "https://us.posthog.com/api/projects/1/query/",
    );
    for (const host of [
      "http://eu.posthog.com",
      "https://evil.example",
      "https://posthog.com.evil.example",
      "https://user:pw@eu.posthog.com",
      "https://eu.posthog.com:8443",
    ]) {
      expect(() => queryUrl(host, "1")).toThrow(/HOG_HOST/);
    }
  });

  it("takes only a numeric project id", () => {
    expect(() => queryUrl("https://eu.posthog.com", "1/../../x")).toThrow(/HOG_PROJECT_ID/);
  });
});

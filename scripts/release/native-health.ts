#!/usr/bin/env bun
// The health gate (ND-9, specs/native-distribution.md AC10). native-health.yml runs it every 30
// minutes: for each channel's newest published build it asks PostHog (HogQL, personless counts of
// events) for the last 24 h of `native_launch`, posthog-rs `$exception` (panics) and
// `native_unclean_exit` (hard crashes, counted against the build that crashed). A crash-free
// launch rate under THRESHOLD with at least MIN_LAUNCHES launches pauses the channel's Moduo Native
// rollout (KV `native:<channel>`, as desktop-rollout.yml kind=app writes it) and opens an issue.
// It only ever pauses: nothing here writes `paused: false`. Resume with desktop-rollout.yml.
//
//   bun scripts/release/native-health.ts check --origin <update server> [--open-issues <file>]
//       env HOG_PERSONAL_API_KEY, HOG_PROJECT_ID, HOG_HOST. Prints the unhealthy channels as one
//       JSON line ([] when none). Exit 3: some channel couldn't be checked (the list still holds
//       the others). --open-issues: a `gh issue list --author app/github-actions --json title`
//       file; a channel whose issue (opened by this workflow) is still open is skipped.
//   bun scripts/release/native-health.ts plan --report <one entry of check's list> --config <the KV value, or none>
//       prints {"write": <new KV value or null>, "title": ..., "body": ...}
//
// Exit 0: done. 1: failed. 2: usage.
import { readFileSync } from "node:fs";

import { currentBuild } from "./native-publish";

/** Pause under this crash-free launch rate... */
export const THRESHOLD = 0.97;
/** ...but only with at least this many launches of the build in the window. */
export const MIN_LAUNCHES = 20;
export const WINDOW_HOURS = 24;
export const CHANNELS = ["staging", "production"] as const;

const CHANNEL = /^(staging|production)$/;

export interface Counts {
  launches: number;
  panics: number;
  uncleanExits: number;
}

/** One unhealthy channel, as check reports it and plan reads it. */
export interface Report {
  channel: string;
  build: number;
  counts: Counts;
  rate: number;
}

export type Decision =
  | { action: "none"; reason: string }
  /** Write `value` to native:<channel>, then open the issue. */
  | { action: "pause"; value: string; rate: number }
  /** Already paused: open the issue, write nothing. */
  | { action: "report"; rate: number };

/** Crash-free launches over launches, never below 0; null with no launches. */
export function crashFreeRate(c: Counts): number | null {
  if (c.launches <= 0) return null;
  return Math.max(0, 1 - (c.panics + c.uncleanExits) / c.launches);
}

/** The channel's settings as the update server reads them (server.ts parseConfig). */
function parseConfig(raw: string | null): { rollout: number; paused: boolean } {
  const PAUSED = { rollout: 0, paused: true };
  if (raw === null) return { rollout: 100, paused: false };
  try {
    const value = JSON.parse(raw) as { rollout?: unknown; paused?: unknown } | null;
    if (typeof value !== "object" || value === null) return PAUSED;
    const rollout = value.rollout ?? 100;
    const paused = value.paused ?? false;
    if (typeof rollout !== "number" || !Number.isFinite(rollout) || typeof paused !== "boolean")
      return PAUSED;
    return { rollout: Math.min(100, Math.max(0, rollout)), paused };
  } catch {
    return PAUSED;
  }
}

/** The rule. `config` is the KV value native:<channel> (null when unset). */
export function decide(input: {
  build: number | null;
  counts: Counts;
  config: string | null;
}): Decision {
  if (input.build === null) return { action: "none", reason: "nothing published" };
  const rate = crashFreeRate(input.counts);
  if (input.counts.launches < MIN_LAUNCHES || rate === null)
    return { action: "none", reason: `${input.counts.launches} launches, under ${MIN_LAUNCHES}` };
  if (rate >= THRESHOLD) return { action: "none", reason: `crash-free ${pct(rate)}` };
  const config = parseConfig(input.config);
  if (config.paused) return { action: "report", rate };
  return {
    action: "pause",
    value: JSON.stringify({ rollout: config.rollout, paused: true }),
    rate,
  };
}

const pct = (rate: number) => `${(rate * 100).toFixed(1)}%`;

function checkBuild(build: number) {
  if (!Number.isSafeInteger(build) || build <= 0) throw new Error(`not a build number: ${build}`);
}

/** The HogQL that counts the build's launches and crashes: events, never people. */
export function healthQuery(channel: string, build: number, hours = WINDOW_HOURS): string {
  if (!CHANNEL.test(channel)) throw new Error(`not a channel: ${JSON.stringify(channel)}`);
  checkBuild(build);
  if (!Number.isSafeInteger(hours) || hours <= 0) throw new Error(`bad window: ${hours}`);
  return [
    "SELECT",
    `  countIf(event = 'native_launch' AND toInt(properties.build) = ${build}) AS launches,`,
    `  countIf(event = '$exception' AND properties.$lib = 'posthog-rs' AND toInt(properties.build) = ${build}) AS panics,`,
    `  countIf(event = 'native_unclean_exit' AND coalesce(toInt(properties.crashed_build), toInt(properties.build)) = ${build}) AS unclean_exits`,
    "FROM events",
    `WHERE timestamp > now() - INTERVAL ${hours} HOUR`,
    `  AND properties.channel = '${channel}'`,
    "  AND event IN ('native_launch', '$exception', 'native_unclean_exit')",
  ].join("\n");
}

/** The counts from the query API's answer ({results: [[launches, panics, unclean_exits]]}). */
export function parseCounts(body: unknown): Counts {
  const row = (body as { results?: unknown } | null)?.results;
  const first = Array.isArray(row) ? row[0] : undefined;
  if (!Array.isArray(first) || first.length < 3)
    throw new Error(`PostHog answered no counts: ${JSON.stringify(body).slice(0, 200)}`);
  const [launches, panics, uncleanExits] = first.slice(0, 3).map(Number);
  for (const n of [launches, panics, uncleanExits])
    if (!Number.isSafeInteger(n) || n! < 0)
      throw new Error(`PostHog answered a bad count: ${JSON.stringify(first)}`);
  return { launches: launches!, panics: panics!, uncleanExits: uncleanExits! };
}

export const issueTitle = (channel: string, build: number) =>
  `Moduo Native health gate: ${channel} build ${build} paused`;

export function issueBody(r: Report, wrote: boolean): string {
  const crashes = r.counts.panics + r.counts.uncleanExits;
  return [
    `The newest Moduo Native build on **${r.channel}**, build \`${r.build}\`, launched cleanly ${pct(r.rate)} of the time in the last ${WINDOW_HOURS} h (${crashes} crashes in ${r.counts.launches} launches: ${r.counts.panics} panics, ${r.counts.uncleanExits} unclean exits), under the gate's ${pct(THRESHOLD)}.`,
    "",
    wrote
      ? `native-health.yml paused the channel (KV \`native:${r.channel}\`): no install is offered an update until it is resumed.`
      : `The channel was already paused (KV \`native:${r.channel}\`); nothing was written.`,
    "",
    "Next: look at the crashes in PostHog Error Tracking, ship a fixed build (or revoke this one), then resume with the *Desktop rollout* workflow (kind app). The gate never resumes by itself.",
    "Close this issue once a newer build is published: while it is open the gate doesn't report this build again, and closing it earlier asks to pause again.",
  ].join("\n");
}

/** Every channel whose newest build is unhealthy and not reported yet (no open issue). */
export async function checkChannels(input: {
  channels: readonly string[];
  currentBuild: (channel: string) => Promise<number | null>;
  counts: (channel: string, build: number) => Promise<Counts>;
  openIssues: string[];
  log?: (line: string) => void;
  /** A channel that couldn't be checked; the others still are. */
  onError?: (channel: string, err: Error) => void;
}): Promise<Report[]> {
  const log = input.log ?? (() => {});
  const out: Report[] = [];
  for (const channel of input.channels) {
    let build: number | null;
    let counts: Counts;
    try {
      build = await input.currentBuild(channel);
      if (build === null) {
        log(`${channel}: nothing published`);
        continue;
      }
      counts = await input.counts(channel, build);
    } catch (err) {
      if (!input.onError) throw err;
      input.onError(channel, err as Error);
      continue;
    }
    const d = decide({ build, counts, config: null });
    log(
      `${channel} build ${build}: ${counts.launches} launches, ${counts.panics} panics, ${counts.uncleanExits} unclean exits → ${d.action === "none" ? d.reason : "unhealthy"}`,
    );
    if (d.action === "none") continue;
    if (input.openIssues.includes(issueTitle(channel, build))) {
      log(`${channel} build ${build}: already reported (open issue)`);
      continue;
    }
    out.push({ channel, build, counts, rate: d.rate });
  }
  return out;
}

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** Runs the query through PostHog's query API (the personal key needs query read). */
export async function queryCounts(
  env: { key: string; project: string; host: string },
  channel: string,
  build: number,
  f: Fetch = fetch,
): Promise<Counts> {
  const res = await f(`${env.host.replace(/\/+$/, "")}/api/projects/${env.project}/query/`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.key}`, "content-type": "application/json" },
    body: JSON.stringify({
      name: "native-health",
      query: { kind: "HogQLQuery", query: healthQuery(channel, build) },
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`PostHog query answered HTTP ${res.status}: ${text.slice(0, 300)}`);
  return parseCounts(JSON.parse(text));
}

function flags(args: string[]): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]!;
    const value = args[i + 1];
    if (!name.startsWith("--") || value === undefined) throw new Error(`bad argument ${name}`);
    out[name.slice(2)] = value;
  }
  return out;
}

const USAGE = `usage:
  bun scripts/release/native-health.ts check --origin <url> [--open-issues <gh issue list --json title file>]
  bun scripts/release/native-health.ts plan --report <json> --config <kv value|none>`;

async function runCheck(f: Record<string, string>): Promise<number> {
  const env = {
    key: process.env.HOG_PERSONAL_API_KEY ?? "",
    project: process.env.HOG_PROJECT_ID ?? "",
    host: process.env.HOG_HOST ?? "",
  };
  if (!env.key || !/^\d+$/.test(env.project) || !/^https:\/\//.test(env.host)) {
    // Like the symbols upload: not set up yet is a notice, not a red run every 30 minutes.
    console.error(
      "::warning::Health gate off: set the HOG_PERSONAL_API_KEY secret (with query read) and the HOG_PROJECT_ID and HOG_HOST variables.",
    );
    console.log("[]");
    return 0;
  }
  let openIssues: string[] = [];
  if (f["open-issues"]) {
    const list = JSON.parse(readFileSync(f["open-issues"], "utf8")) as Array<{ title?: unknown }>;
    openIssues = list.map((i) => String(i.title ?? ""));
  }
  let failed = 0;
  const reports = await checkChannels({
    channels: CHANNELS,
    currentBuild: (channel) => currentBuild({ origin: f.origin!, channel }),
    counts: (channel, build) => queryCounts(env, channel, build),
    openIssues,
    log: (line) => console.error(line),
    onError: (channel, err) => {
      failed += 1;
      console.error(`::error::${channel}: ${err.message}`);
    },
  });
  console.log(JSON.stringify(reports));
  // 3: some channel couldn't be checked; the list still holds the ones that could.
  return failed > 0 ? 3 : 0;
}

function runPlan(f: Record<string, string>): number {
  const r = JSON.parse(f.report!) as Report;
  if (!CHANNEL.test(r.channel)) throw new Error(`not a channel: ${JSON.stringify(r.channel)}`);
  checkBuild(r.build);
  const d = decide({
    build: r.build,
    counts: r.counts,
    config: f.config === "none" ? null : f.config!,
  });
  if (d.action === "none") {
    console.log(JSON.stringify({ write: null, title: null, body: null }));
    return 0;
  }
  const report = { ...r, rate: d.rate };
  console.log(
    JSON.stringify({
      write: d.action === "pause" ? d.value : null,
      title: issueTitle(r.channel, r.build),
      body: issueBody(report, d.action === "pause"),
    }),
  );
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const [command = "", ...rest] = argv;
  let f: Record<string, string>;
  try {
    f = flags(rest);
  } catch (err) {
    console.error(`${(err as Error).message}\n${USAGE}`);
    return 2;
  }
  if (command === "check" && f.origin) return runCheck(f);
  if (command === "plan" && f.report && f.config !== undefined) return runPlan(f);
  console.error(USAGE);
  return 2;
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(`::error::${(err as Error).message}`);
      process.exit(1);
    },
  );
}

#!/usr/bin/env bun
// The health gate (ND-9, specs/native-distribution.md AC10). native-health.yml runs it every 30
// minutes: for each channel's newest published build it asks PostHog (HogQL, personless counts of
// events, never people) for the last 24 h of `native_launch`, posthog-rs `$exception` (panics,
// one per install) and `native_unclean_exit` (hard crashes, counted against the build that
// crashed). A crash-free rate under THRESHOLD over at least MIN_ATTEMPTS attempts (attempts() below)
// pauses the channel on its own, with no approval: the pause job writes KV `native:<channel>` (the
// key desktop-rollout.yml kind=app writes) with a KV-only token, then opens an issue saying it
// paused, or why the pause failed.
// It only ever pauses: nothing here writes `paused: false`. Resume with desktop-rollout.yml.
//
//   bun scripts/release/native-health.ts check --origin <update server> [--open-issues <file>]
//       env HOG_PERSONAL_API_KEY, HOG_PROJECT_ID, HOG_HOST. Prints the unhealthy channels as one
//       JSON line ([] when none). Exit 3: some channel couldn't be checked (the list still holds
//       the others). --open-issues: a `gh issue list --author app/github-actions --json title`
//       file; a channel whose issue (opened by this workflow) is still open is skipped.
//   bun scripts/release/native-health.ts plan --report <one entry of check's list> --config <the KV value, or none>
//       prints {"write": <new KV value, or null when the channel is already paused>}
//   bun scripts/release/native-health.ts issue --report <entry> --outcome paused|already|failed [--value <written>] [--reason <why>]
//       prints {"title": ..., "body": ...}: the issue that records what the pause job did
//
// Exit 0: done. 1: failed. 2: usage.
import { readFileSync } from "node:fs";

import { currentBuild } from "./native-publish";

/** Pause under this crash-free rate... */
export const THRESHOLD = 0.97;
/** ...but only with at least this many attempts to start the build in the window (attempts()). */
export const MIN_ATTEMPTS = 20;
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
  /** Already paused: report it, write nothing. */
  | { action: "report"; rate: number };

const crashes = (c: Counts) => c.panics + c.uncleanExits;

/**
 * Attempts to start the build: its launches plus the crashes that had no launch. A crash before
 * the first window sends no `native_launch`, and the events don't say which crashes had one, so
 * the crashes beyond the launches are taken as crashes without a launch (a lower bound):
 * attempts = max(launches, crashes).
 */
export function attempts(c: Counts): number {
  return Math.max(c.launches, crashes(c));
}

/**
 * Clean launches over attempts: max(0, launches − crashes) / max(launches, crashes); null with
 * none. While crashes ≤ launches this is 1 − crashes / launches, so a healthy build's rate is as
 * before; a build that crashes on every start is at 0.
 */
export function crashFreeRate(c: Counts): number | null {
  const n = attempts(c);
  if (n <= 0) return null;
  return Math.max(0, c.launches - crashes(c)) / n;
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
  const n = attempts(input.counts);
  if (n < MIN_ATTEMPTS || rate === null)
    return { action: "none", reason: `${n} attempts, under ${MIN_ATTEMPTS}` };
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

/**
 * The HogQL that counts the build's launches and crashes. Never people: panics are counted once
 * per install with uniqIf over the event's distinct_id, which the app sets to its random install
 * id (apps/native/crates/health, report.rs), so one install in a panic loop can't pause alone.
 */
export function healthQuery(channel: string, build: number, hours = WINDOW_HOURS): string {
  if (!CHANNEL.test(channel)) throw new Error(`not a channel: ${JSON.stringify(channel)}`);
  checkBuild(build);
  if (!Number.isSafeInteger(hours) || hours <= 0) throw new Error(`bad window: ${hours}`);
  return [
    "SELECT",
    `  countIf(event = 'native_launch' AND toInt(properties.build) = ${build}) AS launches,`,
    `  uniqIf(distinct_id, event = '$exception' AND properties.$lib = 'posthog-rs' AND toInt(properties.build) = ${build}) AS panics,`,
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
  `Moduo Native health gate: ${channel} build ${build} is unhealthy`;

/** What the pause job did for a channel. */
export type Outcome =
  { kind: "paused"; value: string } | { kind: "already" } | { kind: "failed"; reason: string };

/** The issue the pause job opens: the numbers, and what happened to the channel. */
export function issueBody(r: Report, outcome: Outcome): string {
  const key = `KV \`native:${r.channel}\``;
  const what =
    outcome.kind === "paused"
      ? `native-health.yml **paused** the channel (${key} = \`${outcome.value}\`): no install is offered an update until it is resumed.`
      : outcome.kind === "already"
        ? `The channel was **already paused** (${key}); nothing was written.`
        : `**Pause failed:** ${outcome.reason}. The channel is as it was; pause it by hand with the *Desktop rollout* workflow (kind app, paused). Closing this issue lets the gate try again.`;
  return [
    `The newest Moduo Native build on **${r.channel}**, build \`${r.build}\`, started cleanly ${pct(r.rate)} of the time in the last ${WINDOW_HOURS} h, under the gate's ${pct(THRESHOLD)}: ${r.counts.launches} launches, ${r.counts.panics} installs with a panic, ${r.counts.uncleanExits} unclean exits (${attempts(r.counts)} attempts).`,
    "",
    what,
    "",
    "Next: look at the crashes in PostHog Error Tracking, ship a fixed build (or revoke this one), then resume with the *Desktop rollout* workflow (kind app). The gate never resumes by itself.",
    "Close this issue once a newer build is published: while it is open the gate doesn't report this build again, and closing it earlier makes it act again.",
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
      `${channel} build ${build}: ${counts.launches} launches, ${counts.panics} installs with a panic, ${counts.uncleanExits} unclean exits → ${d.action === "none" ? d.reason : "unhealthy"}`,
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

/**
 * The query URL, only on PostHog's own cloud: the personal key goes with the request, so a
 * mistyped or hostile HOG_HOST never receives it.
 */
export function queryUrl(host: string, project: string): string {
  const url = new URL(host);
  const posthog = url.hostname === "posthog.com" || url.hostname.endsWith(".posthog.com");
  if (url.protocol !== "https:" || !posthog || url.username || url.password || url.port) {
    throw new Error(`HOG_HOST must be https://<region>.posthog.com, not ${host}`);
  }
  if (!/^\d+$/.test(project)) throw new Error(`HOG_PROJECT_ID must be a number, not ${project}`);
  return `${url.origin}/api/projects/${project}/query/`;
}

/** Runs the query through PostHog's query API (the personal key needs query read). */
export async function queryCounts(
  env: { key: string; project: string; host: string },
  channel: string,
  build: number,
  f: Fetch = fetch,
): Promise<Counts> {
  const res = await f(queryUrl(env.host, env.project), {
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
  bun scripts/release/native-health.ts plan --report <json> --config <kv value|none>
  bun scripts/release/native-health.ts issue --report <json> --outcome paused|already|failed [--value <v>] [--reason <r>]`;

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

function readReport(text: string): Report {
  const r = JSON.parse(text) as Report;
  if (!CHANNEL.test(r.channel)) throw new Error(`not a channel: ${JSON.stringify(r.channel)}`);
  checkBuild(r.build);
  return r;
}

function runIssue(f: Record<string, string>): number {
  const r = readReport(f.report!);
  let outcome: Outcome;
  if (f.outcome === "paused" && f.value) outcome = { kind: "paused", value: f.value };
  else if (f.outcome === "already") outcome = { kind: "already" };
  else if (f.outcome === "failed" && f.reason) outcome = { kind: "failed", reason: f.reason };
  else throw new Error("--outcome paused needs --value, failed needs --reason");
  console.log(
    JSON.stringify({ title: issueTitle(r.channel, r.build), body: issueBody(r, outcome) }),
  );
  return 0;
}

function runPlan(f: Record<string, string>): number {
  const r = readReport(f.report!);
  const d = decide({
    build: r.build,
    counts: r.counts,
    config: f.config === "none" ? null : f.config!,
  });
  console.log(JSON.stringify({ write: d.action === "pause" ? d.value : null }));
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
  if (command === "issue" && f.report && f.outcome) return runIssue(f);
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

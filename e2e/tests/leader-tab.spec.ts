import { type BrowserContext, expect, type Page, test } from "@playwright/test";

import {
  DEV,
  devWorkspace,
  type Session,
  signIn,
  signInPage,
  stackKeys,
} from "./support/local-stack";

/**
 * DP-2 (specs/data-plane.md AC5) against the local stack:
 *   scripts/agent/e2e.sh tests/leader-tab.spec.ts
 * Two tabs of one person: one leads and sends the background polls, the other
 * sends none and still gets their results. A hidden tab polls nothing (the
 * client heartbeat, `user_op_client_seen`, is the one poll a hidden leader
 * keeps: which device rings depends on it) until it's shown again.
 *
 * The polls are counted by their requests: chat_now (statuses), focus_claims,
 * anw_workspace_enabled, the held-notices count, focus_runs, feature flags and
 * the heartbeat. The slowest of them comes every 60 s, so a window of 65 s
 * sees each one at least once.
 *
 * DP-5 (AC9): the leader's one client_tick a minute carries the heartbeat,
 * chat_now, focus_claims, anw_workspace_enabled and the held count; a hidden
 * leader's tick asks for the stamp alone (`p_shown: false`), which is what
 * "the heartbeat" means here now.
 */

let dev: Session;
let ws: { id: string; inboxId: string };

test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

test.beforeAll(async () => {
  dev = await signIn(DEV);
  ws = await devWorkspace(dev);
});

const HEARTBEAT = /\/rest\/v1\/rpc\/(user_op_client_seen\b|client_tick#stamp)/;
const TICK = /\/rest\/v1\/rpc\/client_tick$/;
const REPLACED = [
  /\/rest\/v1\/rpc\/(chat_now|focus_claims|anw_workspace_enabled|user_op_client_seen)\b/,
  /\/rest\/v1\/notice_deliveries\?.*held_for_focus/,
];
const POLLS = [
  ...REPLACED,
  /\/rest\/v1\/rpc\/client_tick\b/,
  /\/rest\/v1\/focus_runs\?/,
  /\/functions\/v1\/feature-flags\b/,
];
const WINDOW_MS = 65_000;

type Watch = { polls: string[]; since(at: number): string[] };

/** Every poll request the page sends, with the time it left. */
function watchPolls(page: Page): Watch {
  const { url } = stackKeys();
  const seen: Array<{ at: number; url: string }> = [];
  page.on("request", (req) => {
    const u = req.url();
    if (!u.startsWith(url)) return;
    if (!POLLS.some((re) => re.test(u))) return;
    // A stamp-only tick (a hidden leader's, or a return's) is the heartbeat.
    const stamp = /\/rpc\/client_tick\b/.test(u) && req.postDataJSON()?.p_shown === false;
    seen.push({ at: Date.now(), url: stamp ? `${u}#stamp` : u });
  });
  return {
    get polls() {
      return seen.map((s) => s.url);
    },
    since: (at) => seen.filter((s) => s.at >= at).map((s) => s.url),
  };
}

async function openTab(context: BrowserContext): Promise<{ page: Page; watch: Watch }> {
  const page = await context.newPage();
  await signInPage(page, dev, ws.id);
  const watch = watchPolls(page);
  await page.goto("/tasks");
  await expect(page.getByRole("navigation", { name: "Location" })).toBeVisible({ timeout: 30_000 });
  return { page, watch };
}

/** Tell the page it is hidden or shown, as switching tabs does. */
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (h ? "hidden" : "visible"),
    });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("AC5 — with two tabs open only one sends polls; hiding it moves them to the other", async ({
  context,
}) => {
  const one = await openTab(context);
  const two = await openTab(context);
  // Let both boots settle: first loads are not polls on a timer.
  await one.page.waitForTimeout(10_000);

  let from = Date.now();
  await one.page.waitForTimeout(WINDOW_MS);
  const a = one.watch.since(from);
  const b = two.watch.since(from);
  // Exactly one of them polled, and it polled more than the heartbeat.
  expect([a.length > 0, b.length > 0].filter(Boolean)).toHaveLength(1);
  const [leader, follower] = a.length > 0 ? [one, two] : [two, one];
  expect(leader.watch.since(from).some((u) => !HEARTBEAT.test(u))).toBe(true);

  // Hide the leader: the tab still shown takes over, the hidden one goes quiet.
  await setHidden(leader.page, true);
  await leader.page.waitForTimeout(3000);
  from = Date.now();
  await leader.page.waitForTimeout(WINDOW_MS);
  expect(leader.watch.since(from)).toEqual([]);
  expect(follower.watch.since(from).some((u) => !HEARTBEAT.test(u))).toBe(true);
});

test("AC5 — hidden tabs send nothing but the heartbeat until one is shown", async ({ context }) => {
  const one = await openTab(context);
  const two = await openTab(context);
  await one.page.waitForTimeout(10_000);

  await setHidden(one.page, true);
  await setHidden(two.page, true);
  await one.page.waitForTimeout(3000);
  const from = Date.now();
  await one.page.waitForTimeout(WINDOW_MS);
  const sent = [...one.watch.since(from), ...two.watch.since(from)];
  expect(sent.every((u) => HEARTBEAT.test(u))).toBe(true);
  expect(sent.length).toBeLessThanOrEqual(2);

  // Shown again: one refresh of what went stale, from that tab only.
  const shownAt = Date.now();
  await setHidden(two.page, false);
  await expect
    .poll(() => two.watch.since(shownAt).filter((u) => !HEARTBEAT.test(u)).length, {
      timeout: 10_000,
    })
    .toBeGreaterThan(0);
  expect(one.watch.since(shownAt).filter((u) => !HEARTBEAT.test(u))).toEqual([]);
});

test("AC9 — one client_tick a minute replaces the heartbeat, chat_now, focus_claims, ANW and the held count", async ({
  context,
}) => {
  const one = await openTab(context);
  await one.page.waitForTimeout(10_000);

  const from = Date.now();
  await one.page.waitForTimeout(WINDOW_MS);
  const sent = one.watch.since(from);
  const ticks = sent.filter((u) => TICK.test(u));
  expect(ticks.length).toBeGreaterThanOrEqual(1);
  expect(ticks.length).toBeLessThanOrEqual(2);
  expect(sent.filter((u) => REPLACED.some((re) => re.test(u)))).toEqual([]);
});

import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";

import {
  DEV,
  devWorkspace,
  type Session,
  signIn,
  signInPage,
  stackKeys,
} from "./support/local-stack";

/**
 * DP-1 (specs/data-plane.md AC2, AC3) against the local stack:
 *   scripts/agent/e2e.sh tests/sync-burst.spec.ts
 * The Conductor coalesces catch-ups: a return (focus and visibility at once)
 * reads Tasks once, and a burst of focus, online and a realtime rejoin never
 * starts two Tasks catch-ups closer than 2 s. Through all of it, the page never
 * has more than 4 REST requests in flight.
 *
 * A Tasks catch-up is counted by its delta read of `tasks`: since DP-3 a
 * `sync_pull` call whose `tasks` lane has a `since`, or the per-table read
 * (`updated_at=gte.`) it falls back to. Reads that start within a second of
 * each other are one catch-up's pages.
 */

let dev: Session;
let ws: { id: string; inboxId: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  dev = await signIn(DEV);
  ws = await devWorkspace(dev);
});

type Watch = {
  maxInFlight: () => number;
  /** Start times (ms since the page opened) of Tasks delta reads. */
  taskDeltas: number[];
  lastRestAt: () => number;
  now: () => number;
};

function watchRest(page: Page): Watch {
  const rest = `${stackKeys().url}/rest/v1/`;
  const t0 = Date.now();
  const open = new Set<unknown>();
  let max = 0;
  let last = Date.now();
  const taskDeltas: number[] = [];
  page.on("request", (req) => {
    const url = req.url();
    if (!url.startsWith(rest)) return;
    open.add(req);
    max = Math.max(max, open.size);
    last = Date.now();
    if (isTasksDelta(req.method(), url, req.postData())) taskDeltas.push(Date.now() - t0);
  });
  const done = (req: unknown) => {
    if (open.delete(req)) last = Date.now();
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  return {
    maxInFlight: () => max,
    taskDeltas,
    lastRestAt: () => last,
    now: () => Date.now() - t0,
  };
}

/** A delta read of `tasks`: a sync_pull with a `tasks` lane that has a `since`, or the per-table read. */
function isTasksDelta(method: string, url: string, body: string | null): boolean {
  if (method === "GET") return /\/rest\/v1\/tasks\?/.test(url) && url.includes("updated_at=gte.");
  if (method !== "POST" || !/\/rest\/v1\/rpc\/sync_pull(\?|$)/.test(url) || !body) return false;
  try {
    const lanes = (JSON.parse(body) as { p_lanes?: { lane?: string; since?: string | null }[] })
      .p_lanes;
    return (lanes ?? []).some((l) => l.lane === "tasks" && l.since != null);
  } catch {
    return false;
  }
}

/** Reads that start within a second of each other are one catch-up. */
function catchUps(starts: number[]): number[] {
  const out: number[] = [];
  for (const t of starts) if (out.length === 0 || t - out.at(-1)! > 1000) out.push(t);
  return out;
}

/** Wait until the page has sent no REST request for `quietMs`. */
async function quiet(page: Page, watch: Watch, quietMs = 6000) {
  await expect
    .poll(() => Date.now() - watch.lastRestAt(), { timeout: 60_000, intervals: [250] })
    .toBeGreaterThan(quietMs);
}

async function openTasks(page: Page): Promise<{ watch: Watch; sockets: WebSocketRoute[] }> {
  const sockets: WebSocketRoute[] = [];
  // Realtime passes through untouched; closing a socket here makes the client
  // reconnect and its channels rejoin, as after a server restart.
  await page.routeWebSocket(/\/realtime\/v1\//, (socket) => {
    socket.connectToServer();
    sockets.push(socket);
  });
  await signInPage(page, dev, ws.id);
  const watch = watchRest(page);
  await page.goto("/tasks");
  await expect(page.getByRole("navigation", { name: "Location" })).toBeVisible({ timeout: 30_000 });
  await quiet(page, watch);
  return { watch, sockets };
}

test("AC2 — a return (focus and visibility together) reads Tasks once", async ({ page }) => {
  const { watch } = await openTasks(page);
  const from = watch.now();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(8000);
  const after = catchUps(watch.taskDeltas.filter((t) => t >= from));
  expect(after.length).toBe(1);
  expect(watch.maxInFlight()).toBeLessThanOrEqual(4);
});

test("AC2, AC3 — focus, online and a rejoin within a second: catch-ups 2 s apart, never more than 4 requests at once", async ({
  page,
}) => {
  const { watch, sockets } = await openTasks(page);
  expect(sockets.length).toBeGreaterThan(0);
  const socketsBefore = sockets.length;
  const from = watch.now();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForTimeout(300);
  // The realtime socket drops; the client reconnects and every channel rejoins.
  for (const socket of sockets.slice(0, socketsBefore)) await socket.close();
  await expect.poll(() => sockets.length, { timeout: 15_000 }).toBeGreaterThan(socketsBefore);
  await page.waitForTimeout(9000);

  const after = catchUps(watch.taskDeltas.filter((t) => t >= from));
  expect(after.length).toBeGreaterThanOrEqual(1);
  for (let i = 1; i < after.length; i += 1) {
    expect(after[i]! - after[i - 1]!).toBeGreaterThanOrEqual(1900);
  }
  // A leading run, a trailing one and the rejoin's at most: never one per event.
  expect(after.length).toBeLessThanOrEqual(3);
  expect(watch.maxInFlight()).toBeLessThanOrEqual(4);
});

test("AC3 — opening Tasks cold never has more than 4 REST requests in flight", async ({ page }) => {
  const { watch } = await openTasks(page);
  expect(watch.maxInFlight()).toBeLessThanOrEqual(4);
});

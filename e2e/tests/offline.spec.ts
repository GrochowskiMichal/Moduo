import { expect, type Page, test } from "@playwright/test";

import {
  DEV,
  devWorkspace,
  rest,
  runTag,
  type Session,
  signIn,
  signInPage,
  stackKeys,
} from "./support/local-stack";

/**
 * Tasks v3 AC12.2 — the shared store offline (TV-D11a, default g), against
 * the local stack:
 *   bun run local:up && bun run env:local
 *   MODUO_TARGET=web ./node_modules/.bin/rsbuild dev --host 127.0.0.1 --port 8131
 *   E2E_BASE_URL=http://127.0.0.1:8131 bunx playwright test --project=e2e tests/offline.spec.ts
 * Opening with the server out of reach shows the device copy, read-only; a
 * capture and a check-off made offline wait ("2 waiting to sync") and are
 * sent in order once the network is back, without duplicates.
 */

type TaskRow = {
  id: string;
  title: string;
  status: string;
  created_at: string;
  completed_at: string | null;
};

let dev: Session;
let ws: { id: string; inboxId: string };
let tag: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  dev = await signIn(DEV);
  ws = await devWorkspace(dev);
  tag = runTag();
});

async function createTask(title: string): Promise<TaskRow> {
  const [row] = await rest<TaskRow[]>(dev, "tasks", {
    method: "POST",
    body: {
      workspace_id: ws.id,
      bucket_id: ws.inboxId,
      title,
      status: "todo",
      owner_id: dev.user.id,
      assignee_id: dev.user.id,
      position: `z${tag}${title}`,
    },
  });
  return row;
}

const tasksTitled = (title: string) =>
  rest<TaskRow[]>(
    "service",
    `tasks?title=eq.${encodeURIComponent(title)}&deleted_at=is.null&select=id,title,status,created_at,completed_at`,
  );

/**
 * Opens Tasks on `taskId` (a deep link: the shared dev Inbox holds hundreds of
 * runs' tasks, and a long list draws only what's on screen since TV-D11b, so
 * the task is selected and scrolled to rather than looked for at the end).
 */
async function openInbox(page: Page, taskId: string) {
  await signInPage(page, dev, ws.id);
  await page.goto(`/tasks?id=${taskId}`);
  await expect(page.getByRole("navigation", { name: "Location" })).toBeVisible({ timeout: 20_000 });
}

/**
 * Find a task's row by searching for it (the search reads the device copy, so
 * it works offline too). The shared dev Inbox is long, and a long list draws
 * only what's on screen (TV-D11b), so a row isn't looked for by scrolling.
 * Leaves the search empty again.
 */
async function expectFound(page: Page, title: string, count?: number) {
  const field = page.getByLabel("Search tasks");
  if (!(await field.isVisible()))
    await page.getByRole("button", { name: "Search", exact: true }).click();
  await field.fill(title);
  const button = page.getByRole("button", { name: title });
  if (count === undefined) await expect(button).toBeVisible({ timeout: 20_000 });
  else await expect(button).toHaveCount(count, { timeout: 20_000 });
  await field.fill("");
}

/** The device copy is written a moment after the store settles. */
async function waitForDeviceCopy(page: Page, title: string) {
  await expect
    .poll(
      () =>
        page.evaluate(
          ([key, wanted]) =>
            new Promise<boolean>((resolve) => {
              const open = indexedDB.open("moduo-sync");
              // Not there yet: don't create it (the app makes it with its store).
              open.onupgradeneeded = () => open.transaction?.abort();
              open.onerror = () => resolve(false);
              open.onsuccess = () => {
                const db = open.result;
                if (!db.objectStoreNames.contains("workspaces")) {
                  db.close();
                  return resolve(false);
                }
                const get = db.transaction("workspaces").objectStore("workspaces").get(key);
                get.onerror = () => resolve(false);
                get.onsuccess = () => {
                  const rows = (get.result?.tables?.tasks?.rows ?? []) as { title: string }[];
                  db.close();
                  resolve(rows.some((r) => r.title === wanted));
                };
              };
            }),
          [`${dev.user.id}:${ws.id}`, title],
        ),
      { timeout: 15_000 },
    )
    .toBe(true);
}

test("AC12.2 — with the server out of reach, Tasks opens from the device copy, read-only", async ({
  page,
}) => {
  const seeded = await createTask(`On this device ${tag}`);
  await openInbox(page, seeded.id);
  await expect(page.getByRole("button", { name: seeded.title })).toBeVisible({ timeout: 20_000 });
  await waitForDeviceCopy(page, seeded.title);

  // Every request to the stack fails as a lost connection; the app itself
  // still loads (the desktop app ships it; here the dev server serves it).
  const { url } = stackKeys();
  await page.route(`${url}/**`, (route) => route.abort("internetdisconnected"));
  await page.reload();
  await expect(page.getByRole("button", { name: seeded.title })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-live="offline"]')).toContainText("Offline");

  // Read-only: an edit other than a capture or a check-off says "Offline".
  await page.getByRole("button", { name: seeded.title }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Delete/ }).click();
  await expect(page.getByText("Offline", { exact: true }).last()).toBeVisible();
  await expect(page.getByRole("button", { name: seeded.title })).toBeVisible();
  await page.unroute(`${url}/**`);
});

test("AC12.2 — a capture and a check-off made offline wait, then sync in order without duplicates", async ({
  page,
  context,
}) => {
  const seeded = await createTask(`Check me off ${tag}`);
  const captured = `Captured offline ${tag}`;
  await openInbox(page, seeded.id);
  const row = page.getByRole("button", { name: seeded.title });
  await expect(row).toBeVisible({ timeout: 20_000 });

  await context.setOffline(true);
  const status = page.locator('[data-live="offline"]');
  await expect(status).toContainText("Offline");

  // A capture (⌘⇧K): kept on the device, shown at once.
  await page.keyboard.press("ControlOrMeta+Shift+K");
  const line = page.getByRole("dialog").getByRole("textbox").first();
  await line.fill(captured);
  await line.press("Enter");
  await expect(page.getByText("Waiting to sync · Inbox")).toBeVisible();
  await expectFound(page, captured);

  // A check-off: shown done at once. (Found through search, which reads the
  // device copy.)
  await page.getByLabel("Search tasks").fill(seeded.title);
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mark done" }).click();
  await page.getByLabel("Search tasks").fill("");
  // The Offline capsule (LC-1) says "Offline"; the count is in its name and card.
  await expect(status).toHaveAttribute("aria-label", "Offline, 2 changes waiting");
  expect(await tasksTitled(captured)).toHaveLength(0);

  // Back online: sent in order, once each.
  await context.setOffline(false);
  await expect(status).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(async () => (await tasksTitled(captured)).length, { timeout: 15_000 }).toBe(1);
  await expect
    .poll(async () => (await tasksTitled(seeded.title))[0]?.status, { timeout: 15_000 })
    .toBe("done");
  const [created] = await tasksTitled(captured);
  const [done] = await tasksTitled(seeded.title);
  expect(Date.parse(created.created_at)).toBeLessThanOrEqual(Date.parse(done.completed_at ?? ""));

  // A reload (the store reads the server again) still has exactly one.
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Location" })).toBeVisible({ timeout: 20_000 });
  await expectFound(page, captured, 1);
  expect(await tasksTitled(captured)).toHaveLength(1);
});

/** The device copy's record for this person and workspace, as stored. */
function readCopy(page: Page) {
  return page.evaluate(
    (key) =>
      new Promise<{ v: number; rows: number; outbox: string[] } | null>((resolve) => {
        const open = indexedDB.open("moduo-sync");
        open.onupgradeneeded = () => open.transaction?.abort();
        open.onerror = () => resolve(null);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("workspaces")) {
            db.close();
            return resolve(null);
          }
          const get = db.transaction("workspaces").objectStore("workspaces").get(key);
          get.onerror = () => resolve(null);
          get.onsuccess = () => {
            const rec = get.result;
            db.close();
            if (!rec) return resolve(null);
            const tables = Object.values(rec.tables ?? {}) as { rows: unknown[] }[];
            resolve({
              v: rec.v,
              rows: tables.reduce((n, t) => n + (t.rows?.length ?? 0), 0),
              outbox: (rec.outbox ?? []).map(
                (e: { task?: { title: string } }) => e.task?.title ?? "",
              ),
            });
          };
        };
      }),
    `${dev.user.id}:${ws.id}`,
  );
}

test("Track C — a capture made offline survives a sign-out and syncs after signing back in", async ({
  page,
  context,
}) => {
  const seeded = await createTask(`Anchor ${tag}`);
  const captured = `Captured before sign-out ${tag}`;
  await openInbox(page, seeded.id);
  await expect(page.getByRole("button", { name: seeded.title })).toBeVisible({ timeout: 20_000 });
  await waitForDeviceCopy(page, seeded.title);

  await context.setOffline(true);
  await page.keyboard.press("ControlOrMeta+Shift+K");
  const line = page.getByRole("dialog").getByRole("textbox").first();
  await line.fill(captured);
  await line.press("Enter");
  await expect(page.getByText("Waiting to sync · Inbox")).toBeVisible();
  await page.keyboard.press("Escape");

  // Settings → Account → Log out: it says what hasn't synced, then signs out anyway.
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("moduo:settings:open", { detail: { section: "account" } }),
    ),
  );
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page.getByText(/hasn't synced yet|haven't synced yet/)).toBeVisible();
  await page.getByRole("button", { name: "Log out anyway" }).click();

  // The copy lost its rows and kept the capture, under this person's key.
  await expect
    .poll(() => readCopy(page), { timeout: 15_000 })
    .toEqual({ v: 0, rows: 0, outbox: [captured] });
  expect(await tasksTitled(captured)).toHaveLength(0);

  // Back online, signed in again: the capture goes, once.
  await context.setOffline(false);
  await signInPage(page, dev, ws.id);
  await page.goto(`/tasks?id=${seeded.id}`);
  await expect(page.getByRole("navigation", { name: "Location" })).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await tasksTitled(captured)).length, { timeout: 20_000 }).toBe(1);
  await expectFound(page, captured, 1);
});

import { expect, type Page, test } from "@playwright/test";

import {
  endFocusRuns,
  rest,
  rpc,
  runTag,
  type Session,
  setLocalPassword,
  signIn,
  signInPage,
  stackKeys,
} from "./support/local-stack";

/**
 * HW-4 · "keyboard" (AC11, H37 b), on the real app against the local stack:
 * Home runs from the keyboard. Arrows move between tiles (and turn the page at
 * its edge), Enter expands, Esc closes and gives focus back to the tile, Space
 * runs the tile's one-step control, Tab enters a tile and Esc leaves it, ⌘↵
 * opens the module, E edits, and in edit mode arrows move a tile and ⇧arrows
 * resize it. The ring shows on whatever has focus. The keys come from the one
 * key table, so a person's own key works too.
 *   bun run local:up && bun run env:local
 *   scripts/agent/e2e.sh tests/home-keys.spec.ts
 * It uses a person of its own (home-keys@moduo.local) in a workspace it makes
 * and removes, so nobody's Home or data changes.
 */

test.use({ locale: "en-US", viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const WHO = { email: "home-keys@moduo.local", password: "localhomekeys", name: "Kai Keys" };
const MOD = process.platform === "darwin" ? "Meta" : "Control";

let me: Session;
let ws: string;
let tag: string;

async function ensurePerson(): Promise<Session> {
  const { url, service } = stackKeys();
  const admin = {
    apikey: service,
    Authorization: `Bearer ${service}`,
    "Content-Type": "application/json",
  };
  const list = await fetch(`${url}/auth/v1/admin/users?per_page=1000`, { headers: admin });
  const users = ((await list.json()) as { users: Array<{ id: string; email: string }> }).users;
  let user = users.find((u) => u.email === WHO.email);
  if (!user) {
    const created = await fetch(`${url}/auth/v1/admin/users`, {
      method: "POST",
      headers: admin,
      body: JSON.stringify({
        email: WHO.email,
        email_confirm: true,
        user_metadata: { full_name: WHO.name, display_name: WHO.name },
      }),
    });
    user = (await created.json()) as { id: string; email: string };
  }
  setLocalPassword(user.id, WHO.password);
  return signIn(WHO);
}

/** This person's synced preferences, merged with `patch` and stamped newer than the device's. */
async function setPreferences(patch: Record<string, unknown>): Promise<void> {
  const [row] = await rest<Array<{ preferences: Record<string, unknown> }>>(
    "service",
    `user_preferences?user_id=eq.${me.user.id}&select=preferences`,
  );
  await rest("service", "user_preferences?on_conflict=user_id", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: {
      user_id: me.user.id,
      preferences: { ...row?.preferences, ...patch },
      preferences_updated_at: new Date().toISOString(),
    },
  });
}

test.beforeAll(async () => {
  me = await ensurePerson();
  tag = runTag();
  await endFocusRuns(me.user.id);
  await rest("service", `workspaces?owner_id=eq.${me.user.id}&deleted_at=is.null`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
  const [created] = await rest<Array<{ id: string }>>(me, "workspaces", {
    method: "POST",
    body: { name: `Home keys ${tag}`, owner_id: me.user.id },
  });
  ws = created.id;
  // One task in Up next, so the Pomodoro's Start (its one-step control) can run.
  const project = await rpc<{ id: string }>(me, "projects_op_create", {
    p_workspace_id: ws,
    p_project: { name: `Keys ${tag}` },
  });
  const rows = await rpc<Array<{ id: string }> | { id: string }>(me, "tasks_op_create", {
    p_workspace_id: ws,
    p_task: { title: `Write the brief ${tag}`, bucket_id: project.id },
  });
  const task = Array.isArray(rows) ? (rows[0]?.id ?? "") : rows.id;
  await rpc(me, "tasks_op_queue_add", { p_workspace_id: ws, p_task_id: task, p_at: "end" });
  await setPreferences({ keymap: { version: 1, bindings: {} } });
});

test.afterAll(async () => {
  if (!me) return;
  await endFocusRuns(me.user.id);
  await setPreferences({ keymap: { version: 1, bindings: {} } });
  if (!ws) return;
  await rest("service", `dashboard_layouts?workspace_id=eq.${ws}`, { method: "DELETE" });
  await rest("service", `workspaces?id=eq.${ws}`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
});

/**
 *   page 1                     page 2
 *   pomo  pomo  clock clock    clock2 clock2
 *   pomo  pomo  clock clock    clock2 clock2
 *   notes notes
 *   notes notes
 */
async function seedHome(): Promise<void> {
  await rest("service", "dashboard_layouts?on_conflict=user_id,workspace_id,layout_key", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: {
      user_id: me.user.id,
      workspace_id: ws,
      layout_key: "home",
      updated_at: new Date().toISOString(),
      layout_data: {
        version: 2,
        pages: [
          {
            id: "p1",
            widgets: [
              { id: "w-pomo", type: "pomodoro", size: "2x2", x: 0, y: 0, config: {} },
              { id: "w-clock", type: "clock", size: "2x2", x: 2, y: 0, config: {} },
              { id: "w-notes", type: "notes", size: "2x2", x: 0, y: 2, config: {} },
            ],
          },
          {
            id: "p2",
            widgets: [{ id: "w-clock-2", type: "clock", size: "2x2", x: 0, y: 0, config: {} }],
          },
        ],
      },
    },
  });
}

const tile = (page: Page, id: string) => page.locator(`[data-widget-id="${id}"]`);

/** The tile that holds focus (the tile itself or something inside it), or null. */
const focusedTile = (page: Page) =>
  page.evaluate(
    () =>
      document.activeElement?.closest("[data-widget-id]")?.getAttribute("data-widget-id") ?? null,
  );

/** Whether focus sits on the tile itself (not a row or control inside it). */
const onTile = (page: Page, id: string) =>
  page.evaluate((wid) => document.activeElement?.getAttribute("data-widget-id") === wid, id);

/** The focused element shows the keyboard ring. */
const ringShows = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return Boolean(el?.matches(":focus-visible") && getComputedStyle(el).boxShadow !== "none");
  });

async function openHome(page: Page): Promise<void> {
  await seedHome();
  await signInPage(page, me, ws);
  await page.goto("/");
  await expect(tile(page, "w-pomo")).toBeVisible({ timeout: 30_000 });
}

test("keyboard: arrows, Enter, Esc, Space, Tab and ⌘↵ on Home's tiles", async ({ page }) => {
  await openHome(page);

  // One tab stop for the page's tiles: the first in reading order.
  await expect(tile(page, "w-pomo")).toHaveAttribute("tabindex", "0");
  await expect(tile(page, "w-clock")).toHaveAttribute("tabindex", "-1");

  await tile(page, "w-pomo").focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => onTile(page, "w-clock")).toBe(true);
  expect(await ringShows(page)).toBe(true);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => onTile(page, "w-pomo")).toBe(true);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => onTile(page, "w-notes")).toBe(true);
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => onTile(page, "w-pomo")).toBe(true);

  // At the page's edge an arrow turns the page; back again, focus is where it was.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => onTile(page, "w-clock-2")).toBe(true);
  expect(await ringShows(page)).toBe(true);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => onTile(page, "w-clock")).toBe(true);

  // Enter expands; Esc closes the box and gives focus back to the tile, ring on.
  await page.keyboard.press("Enter");
  const box = page.getByRole("dialog", { name: "Clock" });
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect.poll(() => onTile(page, "w-clock")).toBe(true);
  expect(await ringShows(page)).toBe(true);

  // Space runs the tile's one-step control: the Pomodoro starts, then pauses.
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => onTile(page, "w-pomo")).toBe(true);
  await page.keyboard.press("Space");
  await expect(tile(page, "w-pomo").getByRole("button", { name: "Pause" })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(tile(page, "w-pomo").getByRole("button", { name: "Resume" })).toBeVisible();
  await expect.poll(() => onTile(page, "w-pomo")).toBe(true);

  // Tab enters the tile's rows and controls; Esc goes back to the tile, then leaves it.
  await page.keyboard.press("Tab");
  await expect.poll(() => focusedTile(page)).toBe("w-pomo");
  expect(await onTile(page, "w-pomo")).toBe(false);
  expect(await ringShows(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(() => onTile(page, "w-pomo")).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(() => focusedTile(page)).toBeNull();
  // With no tile focused the page keys are back: → turns the page.
  await page.keyboard.press("ArrowRight");
  await expect(tile(page, "w-clock-2")).toBeInViewport();
  await page.keyboard.press("ArrowLeft");
  await expect(tile(page, "w-pomo")).toBeInViewport();

  // ⌘↵ (Ctrl+Enter elsewhere) opens the tile's module.
  await tile(page, "w-notes").focus();
  await page.keyboard.press(`${MOD}+Enter`);
  await expect(page).toHaveURL(/\/notes/);
});

test("keyboard: E edits, arrows move the tile and ⇧arrows resize it", async ({ page }) => {
  await openHome(page);
  await tile(page, "w-clock").focus();

  await page.keyboard.press("e");
  await expect(tile(page, "w-clock").getByRole("button", { name: "Remove widget" })).toBeVisible();
  // ⇧← makes it the size before (Clock offers 1×1, 2×1 and 2×2, HW-40): 2×2 to 2×1, in place.
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(tile(page, "w-clock")).toHaveAttribute("data-size", "2x1");
  await expect.poll(() => onTile(page, "w-clock")).toBe(true);
  await page.keyboard.press("Shift+ArrowRight");
  await expect(tile(page, "w-clock")).toHaveAttribute("data-size", "2x2");
  // ← swaps the Clock with the Pomodoro, and focus stays on the Clock.
  await page.keyboard.press("ArrowLeft");
  await expect(tile(page, "w-clock").locator("..")).toHaveCSS("grid-column-start", "1");
  await expect(tile(page, "w-pomo").locator("..")).toHaveCSS("grid-column-start", "3");
  await expect.poll(() => onTile(page, "w-clock")).toBe(true);
  // At its largest size, ⇧→ changes nothing and nothing moves (HW-5, H85 a:
  // the keys resize in place, like the corner).
  await page.keyboard.press("Shift+ArrowRight");
  await expect(tile(page, "w-clock")).toHaveAttribute("data-size", "2x2");
  await expect(tile(page, "w-pomo").locator("..")).toHaveCSS("grid-column-start", "3");

  // E again finishes editing; the arrows move focus again.
  await page.keyboard.press("e");
  await expect(tile(page, "w-clock").getByRole("button", { name: "Remove widget" })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => onTile(page, "w-pomo")).toBe(true);
});

test("keyboard: a person's own key from Settings works on Home", async ({ page }) => {
  await setPreferences({ keymap: { version: 1, bindings: { "home.tile-right": ["L"] } } });
  await openHome(page);
  await tile(page, "w-pomo").focus();
  await page.keyboard.press("l");
  await expect.poll(() => onTile(page, "w-clock")).toBe(true);
});

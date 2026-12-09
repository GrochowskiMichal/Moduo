import { type Browser, expect, type Page, test } from "@playwright/test";

import {
  rest,
  runTag,
  type Session,
  setLocalPassword,
  signIn,
  signInPage,
  stackKeys,
} from "./support/local-stack";

/**
 * Tasks v3 TV-U17 · "role question and welcome once" (AC2–AC7 defaults,
 * AC11.1), on the first-visit modal (AO-10, AC17), on the real app against the
 * local stack: a new person who owns an empty workspace and opens Tasks from
 * its tab gets the role question, then Tasks' three highlights in the
 * first-visit frame; arriving by a link shows nothing; the role sets the first
 * view and the rows; their Inbox holds three teaching tasks; the modal shows
 * once per person, not per device, and reopens from the sidebar's ⋯ and from
 * Help → Show me around. A PM's answer adds the Project kickoff starter. Run
 * it like the other Tasks specs:
 *   bun run local:up && bun run env:local
 *   MODUO_TARGET=web ./node_modules/.bin/rsbuild dev --host 127.0.0.1 --port 8139
 *   E2E_BASE_URL=http://127.0.0.1:8139 bunx playwright test --project=e2e tests/onboarding.spec.ts
 * It uses its own person (newbie@moduo.local), reset before each test.
 */

test.use({ locale: "en-US", viewport: { width: 1280, height: 800 } });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const NEWBIE = { email: "newbie@moduo.local", password: "localnewbie", name: "Nova Newbie" };

let newbie: Session;

/** The throwaway person, created once; their preferences start empty. */
async function ensureNewbie(): Promise<Session> {
  const { url, service } = stackKeys();
  const admin = {
    apikey: service,
    Authorization: `Bearer ${service}`,
    "Content-Type": "application/json",
  };
  const list = await fetch(`${url}/auth/v1/admin/users?per_page=1000`, { headers: admin });
  const users = ((await list.json()) as { users: Array<{ id: string; email: string }> }).users;
  let user = users.find((u) => u.email === NEWBIE.email);
  if (!user) {
    const created = await fetch(`${url}/auth/v1/admin/users`, {
      method: "POST",
      headers: admin,
      body: JSON.stringify({
        email: NEWBIE.email,
        email_confirm: true,
        user_metadata: { full_name: NEWBIE.name, display_name: NEWBIE.name },
      }),
    });
    user = (await created.json()) as { id: string; email: string };
  }
  // Auth refuses password writes; set it in SQL (supabase/seed.sql does the same).
  setLocalPassword(user.id, NEWBIE.password);
  return signIn(NEWBIE);
}

/** A fresh, empty workspace of theirs (the earlier ones go), and no onboarding yet. */
async function freshStart(who: Session): Promise<string> {
  await rest("service", `workspaces?owner_id=eq.${who.user.id}&deleted_at=is.null`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
  // An empty domain is "never synced" (gotchas/supabase.md, Prefs sync).
  await rest("service", `user_preferences?user_id=eq.${who.user.id}`, {
    method: "PATCH",
    body: { preferences: {} },
  });
  const [ws] = await rest<Array<{ id: string }>>(who, "workspaces", {
    method: "POST",
    body: { name: `Newbie ${runTag()}`, owner_id: who.user.id },
  });
  return ws.id;
}

type Prefs = {
  tasksOnboarding?: Record<string, unknown>;
  firstVisit?: Record<string, unknown>;
};

async function prefs(who: Session): Promise<Prefs> {
  const [row] = await rest<Array<{ preferences: Prefs }>>(
    "service",
    `user_preferences?user_id=eq.${who.user.id}&select=preferences`,
  );
  return row?.preferences ?? {};
}

async function onboarding(who: Session): Promise<Record<string, unknown>> {
  return (await prefs(who)).tasksOnboarding ?? {};
}

/** The top bar's Tasks tab: an on-purpose open (AO-10). */
const tasksTab = (page: Page) => page.getByRole("button", { name: /^Tasks \(/ });

/** Signed in on Home, then Tasks from its tab. */
async function openTasks(page: Page, who: Session, workspaceId: string) {
  await signInPage(page, who, workspaceId, { welcome: true });
  await page.goto("/");
  await tasksTab(page).click({ timeout: 30_000 });
}

async function newDevice(browser: Browser, who: Session, workspaceId: string): Promise<Page> {
  const context = await browser.newContext({
    locale: "en-US",
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  await openTasks(page, who, workspaceId);
  return page;
}

/** Tasks' first-visit modal (the highlights). */
const frame = (page: Page) => page.locator('[data-slot="first-visit"][data-module="tasks"]');

test.beforeAll(async () => {
  newbie = await ensureNewbie();
});

test("arriving by a link shows nothing; the tab opens it", async ({ page }) => {
  const ws = await freshStart(newbie);
  await signInPage(page, newbie, ws, { welcome: true });
  await page.goto("/tasks");
  // Tasks has drawn (its sidebar), then time for its tasks to load and decide.
  await expect(page.getByRole("button", { name: "Sidebar options" })).toBeAttached({
    timeout: 30_000,
  });
  await page.waitForTimeout(3_000);
  await expect(page.getByRole("heading", { name: "What will you run in Moduo?" })).toHaveCount(0);
  await expect(frame(page)).toHaveCount(0);
  expect((await prefs(newbie)).firstVisit?.tasks).toBeFalsy();
  // Then the tab: an on-purpose open.
  await tasksTab(page).click();
  await expect(page.getByRole("heading", { name: "What will you run in Moduo?" })).toBeVisible({
    timeout: 30_000,
  });
});

test("a module's ⌘ number opens its first visit too: Calendar's still, once", async ({ page }) => {
  const ws = await freshStart(newbie);
  await signInPage(page, newbie, ws, { welcome: true });
  await page.goto("/");
  await expect(tasksTab(page)).toBeVisible({ timeout: 30_000 });
  const calendarTab = page.getByRole("button", { name: /^Calendar \(/ });
  const label = (await calendarTab.getAttribute("aria-label")) ?? "";
  const digit = /(\d)\)$/.exec(label)?.[1] ?? "4";
  await page.keyboard.press(`ControlOrMeta+${digit}`);
  const calendar = page.locator('[data-slot="first-visit"][data-module="calendar"]');
  await expect(calendar.getByRole("heading", { name: "Calendar plans your day" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(calendar.getByRole("button", { name: "Skip" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(calendar).toHaveCount(0);
  await expect
    .poll(async () => (await prefs(newbie)).firstVisit?.calendar, { timeout: 15_000 })
    .toBeTruthy();
  // Once: the tab doesn't bring it back.
  await page.goto("/");
  await calendarTab.click({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await expect(calendar).toHaveCount(0);
});

test("a new person: the role question, the highlights once, teaching tasks, reopen", async ({
  page,
  browser,
}) => {
  const ws = await freshStart(newbie);
  await openTasks(page, newbie, ws);

  // ── The role question first, then the highlights ─────────────────────────
  await expect(page.getByRole("heading", { name: "What will you run in Moduo?" })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: /^Software/ }).click();
  await expect(frame(page).getByRole("heading", { name: "Above the line is yours" })).toBeVisible();
  // The role question hands focus to the highlights.
  await expect(frame(page).getByRole("button", { name: "Next" })).toBeFocused();
  await expect(frame(page).locator('[data-slot="first-visit-clip"] img').first()).toBeAttached();

  // ── Three highlights: dots, Skip and Next, Done on the last ──────────────
  await frame(page).getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "Line things up in Focus" })).toBeVisible();
  await frame(page).getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "@, # and / work everywhere" })).toBeVisible();
  await frame(page).getByRole("button", { name: "Done" }).click();
  await expect(frame(page)).toHaveCount(0);

  // ── The owner's empty workspace: three teaching tasks in the Inbox ───────
  const inbox = page.getByRole("main");
  await expect(inbox.getByText(/anywhere to capture a task/)).toBeVisible({ timeout: 15_000 });
  await expect(inbox.getByText(/in a task’s name to assign, tag or date it/)).toBeVisible();
  await expect(inbox.getByText(/to line it up in Focus/)).toBeVisible();

  // ── Synced: the role and "seen" follow the person ─────────────────────────
  await expect
    .poll(async () => (await onboarding(newbie)).role, { timeout: 15_000 })
    .toBe("developer");
  expect((await onboarding(newbie)).welcomeSeenAt).toBeTruthy();
  expect((await prefs(newbie)).firstVisit?.tasks).toBeTruthy();

  // ── Once per person: not from the tab again, not on another device ───────
  await page.goto("/");
  await tasksTab(page).click({ timeout: 30_000 });
  await expect(inbox.getByText(/anywhere to capture a task/)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await expect(frame(page)).toHaveCount(0);
  const other = await newDevice(browser, newbie, ws);
  await expect(other.getByRole("main").getByText(/anywhere to capture a task/)).toBeVisible({
    timeout: 30_000,
  });
  await other.waitForTimeout(1_500);
  await expect(frame(other)).toHaveCount(0);
  await other.context().close();

  // ── Reopens from the sidebar's ⋯ and from Help → Show me around ──────────
  await page.getByRole("button", { name: "Sidebar options" }).click({ force: true });
  await page.getByRole("menuitem", { name: "Show me around" }).click();
  await expect(page.getByRole("heading", { name: "Above the line is yours" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(frame(page)).toHaveCount(0);
  // Help is a submenu of your menu (dock and island LC-3).
  await page.getByRole("button", { name: /^Your status/ }).click();
  await page.getByRole("button", { name: "Help" }).click();
  await page.getByRole("menuitem", { name: "Show me around" }).click();
  await expect(page.getByRole("heading", { name: "Above the line is yours" })).toBeVisible();
  await frame(page).getByRole("button", { name: "Skip" }).click();
  await expect(frame(page)).toHaveCount(0);
});

test("a PM's answer opens All (no project yet) and adds the Project kickoff starter", async ({
  page,
}) => {
  const ws = await freshStart(newbie);
  await openTasks(page, newbie, ws);
  await expect(page.getByRole("heading", { name: "What will you run in Moduo?" })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: /^Projects for a team/ }).click();
  await expect(page.getByText(/Project kickoff is in your templates/)).toBeVisible({
    timeout: 15_000,
  });
  const rows = await rest<Array<{ name: string; shared: boolean }>>(
    "service",
    `project_templates?workspace_id=eq.${ws}&owner_id=eq.${newbie.user.id}&select=name,shared`,
  );
  expect(rows).toEqual([{ name: "Project kickoff", shared: false }]);
  await frame(page).getByRole("button", { name: "Skip" }).click();
  // All, with no projects yet, says how to make one.
  await expect(page.getByText("No projects yet")).toBeVisible();
});

import { expect, type Page, type Request, test } from "@playwright/test";

import {
  DEV,
  devWorkspace,
  endFocusRuns,
  ensureTeammate,
  removeRun,
  rest,
  rpc,
  runTag,
  type Session,
  signIn,
  signInPage,
} from "./support/local-stack";

/**
 * Tasks v3 AC1 — the trust pass (TV-P0), item by item, against the local
 * stack. Run it with the stack up and a dev server pointed at it:
 *   bun run local:up && bun run env:local
 *   MODUO_TARGET=web ./node_modules/.bin/rsbuild dev --host 127.0.0.1 --port 8131
 *   E2E_BASE_URL=http://127.0.0.1:8131 bunx playwright test --project=e2e tests/trust-pass.spec.ts
 * MCP paging past 1,000 (AC1.13) and "a blocks link blocks" (AC1.14) are
 * TV-D8's and join this file with it.
 */

type TaskRow = { id: string; title: string; status: string; bucket_id: string };

// The panel names the project's status (TV-D9); the seeded default is spelled
// "Won't do", the app's own label "Won’t do".
const WONT_DO_STATUS = /^Status: Won[’']t do$/;

let dev: Session;
let mate: Session;
let ws: { id: string; inboxId: string };
let tag: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  dev = await signIn(DEV);
  ws = await devWorkspace(dev);
  mate = await ensureTeammate(ws.id);
  tag = runTag();
});

/** Projects this run made; soft-deleted at the end (with their tasks and the
 *  Inbox ones tagged with this run) so the shared dev workspace stays under
 *  the app's 500-project first-load read. */
const created: string[] = [];

test.afterAll(async () => {
  await removeRun(ws.id, tag, created);
});

async function createTask(
  as: Session,
  fields: { title: string; bucketId: string; parentId?: string; status?: string },
): Promise<TaskRow> {
  const [row] = await rest<TaskRow[]>(as, "tasks", {
    method: "POST",
    body: {
      workspace_id: ws.id,
      bucket_id: fields.bucketId,
      title: fields.title,
      parent_id: fields.parentId ?? null,
      status: fields.status ?? "todo",
      owner_id: as.user.id,
      assignee_id: as.user.id,
      position: `z${tag}${fields.title}`,
    },
  });
  return row;
}

async function createProject(as: Session, name: string): Promise<{ id: string }> {
  const [row] = await rest<Array<{ id: string }>>(as, "buckets", {
    method: "POST",
    body: { workspace_id: ws.id, owner_id: as.user.id, name, position: `z${tag}` },
  });
  created.push(row.id);
  return row;
}

/** A project only its owner sees: new projects are shared with the workspace
 *  (a workspace grant); taking that grant away makes it private. */
async function createPrivateProject(as: Session, name: string): Promise<{ id: string }> {
  const project = await createProject(as, name);
  await rest(
    "service",
    `resource_grants?resource_type=eq.bucket&resource_id=eq.${project.id}&subject_type=eq.workspace`,
    { method: "DELETE" },
  );
  return project;
}

const taskById = async (id: string) =>
  (await rest<TaskRow[]>("service", `tasks?id=eq.${id}&select=id,title,status,bucket_id`))[0];

async function openTasks(page: Page, taskId?: string) {
  await signInPage(page, dev, ws.id);
  await page.goto(taskId ? `/tasks?id=${taskId}` : "/tasks");
  await expect(page.getByRole("navigation", { name: "Location" })).toBeVisible({ timeout: 20_000 });
}

/** The sidebar's Focus (TV-F7: the Plan · Focus switch is gone). */
async function openFocus(page: Page) {
  await page
    .getByRole("navigation", { name: "Tasks" })
    .getByRole("button", { name: /^Focus\b/ })
    .first()
    .click();
  // Not the loading skeleton (same data-slot, aria-busy): its Now card comes after.
  await expect(page.locator('[data-slot="focus-view"]:not([aria-busy="true"])')).toBeVisible({
    timeout: 20_000,
  });
}

/** Writes the page sends for a task: field saves and intent ops. */
function trackWrites(page: Page) {
  const writes: string[] = [];
  page.on("request", (req: Request) => {
    const url = req.url();
    if (req.method() === "GET") return;
    const m = /rest\/v1\/(rpc\/tasks_op_[a-z_]+|tasks)\b/.exec(url);
    // The repeat roll-over is the app's own, once per load (TV-D8); with the
    // shared store (TV-D11a) it follows the Done tasks, which arrive after the
    // open ones are on screen, so it can land inside the window watched here.
    if (m && m[1] !== "rpc/tasks_op_catch_up") writes.push(`${req.method()} ${m[1]}`);
  });
  return writes;
}

// The detail panel's Reopen (TV-P0). A listed Won't do row's status icon is
// named "Reopen" too since TV-U10, so look in the right pane.
const reopen = (page: Page) =>
  page.getByTestId("tasks-right").getByRole("button", { name: "Reopen" });

test("AC1.4 — a Won't do task stays reachable and reopens", async ({ page }) => {
  // In a project: All never lists your Inbox (TV-U15).
  const project = await createProject(dev, `Won't do ${tag}`);
  const t = await createTask(dev, { title: `Won't do me ${tag}`, bucketId: project.id });
  await openTasks(page, t.id);
  // Chosen in its project, marked Won't do in All: it stays in view with Reopen.
  await page.getByRole("button", { name: /^All ,/ }).click();
  await expect(page.getByRole("textbox", { name: "Task title" })).toHaveValue(t.title);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Won’t do" }).click();
  await expect(page.getByRole("button", { name: WONT_DO_STATUS })).toBeVisible();
  await expect(reopen(page)).toBeVisible();
  await expect.poll(async () => (await taskById(t.id)).status).toBe("archived");

  // It's on the Won't do list from the sidebar's ⋯ (TV-U15).
  await page.getByRole("button", { name: "Sidebar options" }).click();
  await page.getByRole("menuitem", { name: /^Won’t do/ }).click();
  await expect(page.locator(`[data-task-id="${t.id}"]`)).toBeVisible();

  // A deep link straight to the Won't do task opens it, with Reopen.
  await page.goto(`/tasks?id=${t.id}`);
  await expect(page.getByRole("button", { name: WONT_DO_STATUS })).toBeVisible({
    timeout: 20_000,
  });
  await reopen(page).click();
  await expect(page.getByRole("button", { name: "Status: To do" })).toBeVisible();
  await expect.poll(async () => (await taskById(t.id)).status).toBe("todo");
});

test("AC1.4 — Won't do tasks are listed by Filter → Status (TV-U2)", async ({ page }) => {
  const project = await createProject(dev, `Filter me ${tag}`);
  const open = await createTask(dev, { title: `Still open ${tag}`, bucketId: project.id });
  const gone = await createTask(dev, {
    title: `Not doing ${tag}`,
    bucketId: project.id,
    status: "archived",
  });
  await openTasks(page, open.id);
  await expect(page.getByRole("button", { name: open.title })).toBeVisible();
  await expect(page.getByRole("button", { name: gone.title })).toHaveCount(0);

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("option", { name: "Status" }).click();
  await page.getByRole("option", { name: /Won’t do/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("group", { name: "Status is Won’t do" })).toBeVisible();
  await expect(page.getByRole("button", { name: open.title })).toHaveCount(0);

  // Listed once, it opens with TV-P0's Reopen.
  await page.getByRole("button", { name: gone.title }).click();
  await expect(page.getByRole("button", { name: WONT_DO_STATUS })).toBeVisible();
  await reopen(page).click();
  await expect.poll(async () => (await taskById(gone.id)).status).toBe("todo");
  // Leave the shared dev workspace as it was.
  const at = new Date().toISOString();
  await rest("service", `tasks?bucket_id=eq.${project.id}`, {
    method: "PATCH",
    body: { deleted_at: at },
  });
  await rest("service", `buckets?id=eq.${project.id}`, {
    method: "PATCH",
    body: { deleted_at: at },
  });
});

test("AC1.5 — a skeleton while loading, never “Nothing here yet”", async ({ page }) => {
  await signInPage(page, dev, ws.id);
  // Hold the task list back so the first paint is the loading state.
  await page.route("**/rest/v1/tasks?*", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto("/tasks");
  await expect(page.getByRole("status", { name: "Loading tasks" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("Nothing here yet")).toHaveCount(0);
  await expect(page.getByRole("status", { name: "Loading tasks" })).toHaveCount(0, {
    timeout: 20_000,
  });
  await expect(page.getByText("Nothing here yet")).toHaveCount(0);
});

test("AC1.6 — Focus time is saved while you're on Notes", async ({ page }) => {
  const t = await createTask(dev, { title: `Focus on me ${tag}`, bucketId: ws.inboxId });
  await rpc(dev, "tasks_op_queue_add", { p_workspace_id: ws.id, p_task_id: t.id, p_at: "top" });
  // A session another test left would be the Now card instead (TV-F7).
  await endFocusRuns(dev.user.id);
  await openTasks(page, t.id);
  await openFocus(page);
  await page.getByRole("button", { name: /^Start/ }).click();
  // Leave Tasks: the save must not wait for it.
  await page.getByRole("button", { name: /^Notes/ }).click();
  // Notes is a lazy route: on a fresh dev server its first visit compiles it.
  await expect(page).toHaveURL(/\/notes/, { timeout: 20_000 });
  await page.waitForTimeout(3000);
  const saved = page.waitForRequest((r) => r.url().includes("rpc/tasks_op_track_time"));
  // Pause from the Focus capsule's card in the bottom bar (LC-1).
  await page.getByRole("button", { name: /^Focus on / }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await saved;
  await expect
    .poll(async () => {
      const rows = await rest<Array<{ seconds: number }>>(
        "service",
        `task_time_entries?task_id=eq.${t.id}&select=seconds`,
      );
      return rows.reduce((n, r) => n + r.seconds, 0);
    })
    .toBeGreaterThanOrEqual(2);
});

test("AC1.8 — moving a parent moves its subtasks", async ({ page }) => {
  const project = await createProject(dev, `Move here ${tag}`);
  const parent = await createTask(dev, { title: `Parent ${tag}`, bucketId: ws.inboxId });
  const a = await createTask(dev, {
    title: `Sub A ${tag}`,
    bucketId: ws.inboxId,
    parentId: parent.id,
  });
  const b = await createTask(dev, {
    title: `Sub B ${tag}`,
    bucketId: ws.inboxId,
    parentId: parent.id,
  });
  await openTasks(page, parent.id);
  await page.getByRole("button", { name: /^Project: .*Move to another project$/ }).click();
  // Pick by typing: the dev workspace's project list is long (TV-U13's
  // picker filters as you type).
  await page.getByPlaceholder("Move to…").fill(`Move here ${tag}`);
  await page.getByRole("option", { name: new RegExp(`Move here ${tag}`) }).click();
  await expect.poll(async () => (await taskById(a.id)).bucket_id).toBe(project.id);
  await expect.poll(async () => (await taskById(b.id)).bucket_id).toBe(project.id);
  expect((await taskById(parent.id)).bucket_id).toBe(project.id);
});

test("AC1.9 — New in Focus lands in Up next", async ({ page }) => {
  const anchor = await createTask(dev, { title: `Now ${tag}`, bucketId: ws.inboxId });
  await rpc(dev, "tasks_op_queue_add", {
    p_workspace_id: ws.id,
    p_task_id: anchor.id,
    p_at: "top",
  });
  await openTasks(page, anchor.id);
  await openFocus(page);
  await page.getByRole("button", { name: "Create new (⌘N)" }).click();
  const title = `Captured in Focus ${tag}`;
  await page.getByRole("textbox").first().fill(title);
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => {
      const [row] = await rest<Array<{ id: string }>>(
        "service",
        `tasks?title=eq.${encodeURIComponent(title)}&select=id`,
      );
      if (!row) return 0;
      const queued = await rest<unknown[]>(
        "service",
        `task_queue?task_id=eq.${row.id}&user_id=eq.${dev.user.id}&select=id`,
      );
      return queued.length;
    })
    .toBe(1);
});

test("AC1.10 + AC1.7 — a task in a project you can't see: “Private project”, its link opens, its notice names it", async ({
  page,
}) => {
  // The owner files a task in their own project and gives it to a teammate,
  // who can see the task but not the project. Assignments from one person
  // within an hour gather on one unread notice (TV-D12, AC5.7), so the
  // teammate reads what's there first: this one starts its own.
  await rpc(mate, "notifications_op_mark_all_read", { p_workspace_id: ws.id });
  const secret = await createPrivateProject(dev, `Owner only ${tag}`);
  const t = await createTask(dev, { title: `Assigned to teammate ${tag}`, bucketId: secret.id });
  await rpc(dev, "tasks_op_assign", {
    p_workspace_id: ws.id,
    p_task_id: t.id,
    p_assignee_id: mate.user.id,
  });
  await signInPage(page, mate, ws.id);
  await page.goto(`/tasks?id=${t.id}`);
  // The deep link opens THIS task (not another one, not Inbox).
  await expect(page.getByRole("textbox", { name: "Task title" })).toHaveValue(t.title, {
    timeout: 20_000,
  });
  await expect(
    page.getByRole("button", { name: "Project: Private project. Move to another project" }),
  ).toBeVisible();
  await expect(page.getByText(`Owner only ${tag}`)).toHaveCount(0);

  // The bell's card names the task.
  await page
    .getByRole("button", { name: /notifications/i })
    .first()
    .click();
  await expect(page.getByText(`assigned “${t.title}” to you`)).toBeVisible({ timeout: 15_000 });

  // A second one within the hour joins it: one card, counted, still naming the first.
  const t2 = await createTask(dev, { title: `Assigned too ${tag}`, bucketId: secret.id });
  await rpc(dev, "tasks_op_assign", {
    p_workspace_id: ws.id,
    p_task_id: t2.id,
    p_assignee_id: mate.user.id,
  });
  await page.reload();
  await page
    .getByRole("button", { name: /notifications/i })
    .first()
    .click();
  await expect(page.getByText(`assigned you 2 tasks · “${t.title}”`)).toBeVisible({
    timeout: 15_000,
  });
});

test("AC1.7 — a comment's notice names its task", async ({ page }) => {
  const shared = await createProject(dev, `Shared ${tag}`);
  const t = await createTask(dev, { title: `Commented on ${tag}`, bucketId: shared.id });
  // The teammate comments; the task's creator (dev) is told.
  await rpc(mate, "comments_op_add", {
    p_workspace_id: ws.id,
    p_entity_type: "task",
    p_entity_id: t.id,
    p_body: "Looks good to me",
    p_entity_label: t.title,
  });
  await openTasks(page);
  await page
    .getByRole("button", { name: /notifications/i })
    .first()
    .click();
  await expect(page.getByText(`commented on “${t.title}”: “Looks good to me”`)).toBeVisible({
    timeout: 15_000,
  });
});

test("AC1.10 — a link to a task you can't open says “Private item”", async ({ page }) => {
  const secret = await createPrivateProject(dev, `Owner hidden ${tag}`);
  const hidden = await createTask(dev, { title: `Not yours ${tag}`, bucketId: secret.id });
  await signInPage(page, mate, ws.id);
  await page.goto("/tasks");
  // The bundle answered: the sidebar lists All (with or without a count; the
  // teammate's Inbox may be empty, "Inbox is clear").
  await expect(
    page.getByRole("navigation", { name: "Tasks" }).getByRole("button", { name: /^All(\s*,|$)/ }),
  ).toBeVisible({ timeout: 20_000 });
  await page.evaluate((id) => {
    window.dispatchEvent(new CustomEvent("moduo:entity:open", { detail: { type: "task", id } }));
  }, hidden.id);
  await expect(page.getByText("Private item")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(`Not yours ${tag}`)).toHaveCount(0);
  await page.getByRole("button", { name: "Back to your tasks" }).click();
  await expect(page.getByText("Private item")).toHaveCount(0);
});

test("AC1.11 — no “Rescheduled N×”", async ({ page }) => {
  const t = await createTask(dev, { title: `Slipped ${tag}`, bucketId: ws.inboxId });
  await rest("service", `tasks?id=eq.${t.id}`, { method: "PATCH", body: { reschedule_count: 4 } });
  await openTasks(page, t.id);
  // The feed shows comments by default; the trail is under All.
  const feed = page.getByRole("region", { name: "Comments and activity" });
  await feed.getByRole("radio", { name: "All" }).click();
  await expect(feed.getByText(/created this/i).last()).toBeVisible();
  await expect(page.getByText(/Rescheduled \d+×/)).toHaveCount(0);
});

test("AC1.12 — a date popover writes once, and scheduling is in the trail", async ({ page }) => {
  const t = await createTask(dev, { title: `Schedule me ${tag}`, bucketId: ws.inboxId });
  await openTasks(page, t.id);
  const writes = trackWrites(page);
  // The selected row's schedule popover ("s").
  await page.getByRole("grid").focus();
  await page.keyboard.press("s");
  const picker = page.locator('[data-slot="popover-content"]');
  await expect(picker.getByText("Scheduled time")).toBeVisible();
  await picker.getByRole("button", { name: "Tomorrow" }).click();
  const time = picker.getByLabel("Time");
  await time.fill("10:30");
  await time.fill("11:45");
  expect(writes).toEqual([]);
  await time.press("Enter");
  await expect(picker).toHaveCount(0);
  await expect.poll(() => writes.length).toBe(1);
  expect(writes).toEqual(["POST rpc/tasks_op_reschedule"]);
  // The trail is under the feed's All (it shows comments by default).
  const feed = page.getByRole("region", { name: "Comments and activity" });
  await feed.getByRole("radio", { name: "All" }).click();
  await expect(feed.getByText(/rescheduled this to Tomorrow/)).toBeVisible();
});

test("AC1.3 — ⌘A selects the text in capture", async ({ page }) => {
  await openTasks(page);
  // The capture's title is one editor since TV-U14 (New, ⌘N and ⌘⇧K open it).
  await page.getByRole("button", { name: "New", exact: true }).click();
  const input = page.getByRole("dialog").getByRole("textbox", { name: "Task title" });
  await input.fill("Send March report");
  await input.press("ControlOrMeta+a");
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("Send March report");
  await page.keyboard.press("Escape");

  // ⌘⇧K, the capture from anywhere, too (once the New dialog has closed).
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+K");
  const line = page.getByRole("dialog").getByRole("textbox", { name: "Task title" });
  await line.fill("Read chapter 3");
  await line.press("ControlOrMeta+a");
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("Read chapter 3");
  await page.keyboard.press("Escape");
});

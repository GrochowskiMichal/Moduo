import { expect, type Page, test } from "@playwright/test";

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
 * HW-42 · Countdown (W46, AC3 to AC5), on the real app against the local stack:
 * a day that passed says so, Count up switches the face to Since and Remove
 * takes the tile off Home; the settings save the name as it's typed (the face
 * thumbnails redraw, never remount), the day on pick, and the mode.
 *   bun run local:up && bun run env:local
 *   scripts/agent/e2e.sh tests/home-countdown.spec.ts
 * It uses a person of its own (home-countdown@moduo.local) in a workspace it
 * makes and removes, so nobody's Home or data changes.
 */

const ZONE = "Europe/Warsaw";
test.use({ locale: "en-US", timezoneId: ZONE, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const WHO = {
  email: "home-countdown@moduo.local",
  password: "localhomecountdown",
  name: "Cora Countdown",
};

let me: Session;
let ws: string;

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

test.beforeAll(async () => {
  me = await ensurePerson();
  await rest("service", `workspaces?owner_id=eq.${me.user.id}&deleted_at=is.null`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
  const [created] = await rest<Array<{ id: string }>>(me, "workspaces", {
    method: "POST",
    body: { name: `Home countdown ${runTag()}`, owner_id: me.user.id },
  });
  ws = created.id;
});

test.afterAll(async () => {
  if (!me || !ws) return;
  await rest("service", `dashboard_layouts?workspace_id=eq.${ws}`, { method: "DELETE" });
  await rest("service", `workspaces?id=eq.${ws}`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
});

/** The day `offset` days from today in the test's zone, as YYYY-MM-DD. */
function dayKey(offset: number): string {
  const at = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(at);
}

type Saved = { id: string; type: string; config: Record<string, unknown> };

/** Home with a note and one Countdown at 2×1 beside it. */
async function seedHome(config: Record<string, unknown>): Promise<void> {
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
              { id: "w-notes", type: "notes", size: "2x2", x: 0, y: 0, config: {} },
              { id: "w-count", type: "countdown", size: "2x1", x: 2, y: 0, config },
            ],
          },
        ],
      },
    },
  });
}

async function savedWidgets(): Promise<Saved[]> {
  const [row] = await rest<Array<{ layout_data: { pages: Array<{ widgets: Saved[] }> } }>>(
    "service",
    `dashboard_layouts?workspace_id=eq.${ws}&layout_key=eq.home&select=layout_data`,
  );
  return row?.layout_data.pages[0]?.widgets ?? [];
}

const savedCount = async () => (await savedWidgets()).find((w) => w.id === "w-count");
const tile = (page: Page, id: string) => page.locator(`[data-widget-id="${id}"]`);

async function openHome(page: Page, config: Record<string, unknown>): Promise<void> {
  await seedHome(config);
  await signInPage(page, me, ws);
  await page.goto("/");
  await expect(tile(page, "w-count")).toBeVisible({ timeout: 30_000 });
}

const passed = {
  countdownMode: "date",
  countdownTitle: "Lisbon trip",
  countdownOn: dayKey(-2),
  countdownSetOn: dayKey(-30),
};

test("a passed day says so; Count up switches to Since", async ({ page }) => {
  await openHome(page, passed);
  const count = tile(page, "w-count");
  await expect(count).toContainText("Passed 2 days ago");
  await expect(count).toContainText("Lisbon trip");
  await count.getByRole("button", { name: "Count up" }).click();
  await expect.poll(async () => (await savedCount())?.config.face).toBe("since");
  // Since counts the days since: no Passed line, no buttons.
  await expect(count).not.toContainText("Passed");
  await expect(count.getByRole("button", { name: "Count up" })).toHaveCount(0);
});

test("Remove takes the tile off Home and the layout saves", async ({ page }) => {
  await openHome(page, passed);
  await tile(page, "w-count").getByRole("button", { name: "Remove" }).click();
  await expect(tile(page, "w-count")).toHaveCount(0);
  await expect.poll(async () => (await savedCount()) ?? null).toBeNull();
  expect((await savedWidgets()).map((w) => w.id)).toEqual(["w-notes"]);
});

test("settings: the name saves as you type, the day on pick, then the mode", async ({ page }) => {
  await openHome(page, {});
  const count = tile(page, "w-count");
  await expect(count).toContainText("Count down to a date or an item");
  await count.getByRole("button", { name: "Set up" }).click();
  const box = page.getByRole("dialog", { name: "Countdown settings" });
  await expect(box).toBeVisible();

  // Mark the four face thumbnails: a remount would make new nodes without the mark.
  const thumbs = box.locator('[role="radio"] [inert] > *');
  await expect(thumbs).toHaveCount(4);
  await thumbs.evaluateAll((els) => {
    for (const el of els) (el as HTMLElement & { hw42?: boolean }).hw42 = true;
  });

  await box.getByRole("textbox", { name: "What it counts to" }).pressSequentially("Lisbon trip", {
    delay: 20,
  });
  await expect.poll(async () => (await savedCount())?.config.countdownTitle).toBe("Lisbon trip");
  const kept = await thumbs.evaluateAll(
    (els) => els.filter((el) => (el as HTMLElement & { hw42?: boolean }).hw42).length,
  );
  expect(kept).toBe(4);

  await box.getByRole("button", { name: "Date" }).click();
  await page.getByRole("button", { name: "Tomorrow" }).click();
  await expect.poll(async () => (await savedCount())?.config.countdownOn).toBe(dayKey(1));
  const saved = await savedCount();
  expect(saved?.config).toMatchObject({ countdownMode: "date", countdownSetOn: dayKey(0) });

  // The live tile behind the box counts to it.
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(count).toContainText("Lisbon trip");
  await expect(count).toContainText("1");

  // An item: the mode saves and the picker shows.
  await count.focus();
  await page.keyboard.press("Enter");
  const content = page.getByRole("dialog", { name: "Countdown" });
  await expect(content).toBeVisible();
  await content.getByRole("button", { name: "Widget settings" }).click();
  await box.getByRole("radio", { name: "An item" }).click();
  await expect.poll(async () => (await savedCount())?.config.countdownMode).toBe("item");
  await expect(box.getByRole("combobox", { name: "Item" })).toBeVisible();
});

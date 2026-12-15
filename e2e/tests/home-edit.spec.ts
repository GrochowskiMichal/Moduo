import { expect, type Locator, type Page, test } from "@playwright/test";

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
 * HW-5 · "resize and gallery" (AC8, H59 a, H60 a, H84 a, H85 a), on the real
 * app against the local stack. In edit mode a tile's corner resizes it,
 * snapping to the sizes it offers with the size shown; where a size has no
 * room it says so and nothing changes. The gallery opens in the expanded
 * view's box, by category, and places a widget by click and by drag.
 *   bun run local:up && bun run env:local
 *   scripts/agent/e2e.sh tests/home-edit.spec.ts
 * It uses a person of its own (home-edit@moduo.local) in a workspace it makes
 * and removes, so nobody's Home or data changes.
 */

test.use({ locale: "en-US", viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const WHO = { email: "home-edit@moduo.local", password: "localhomeedit", name: "Eda Edit" };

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

test.beforeAll(async () => {
  me = await ensurePerson();
  tag = runTag();
  await rest("service", `workspaces?owner_id=eq.${me.user.id}&deleted_at=is.null`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
  const [created] = await rest<Array<{ id: string }>>(me, "workspaces", {
    method: "POST",
    body: { name: `Home edit ${tag}`, owner_id: me.user.id },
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

/**
 *   up    up    .     .     pin   pin   timer timer
 *   up    up    .     .     pin   pin   timer timer
 *   .     .     .     .     .     .     .    .
 *   .     .     .     .     .     .     .    .
 */
async function seedHome(extra: Saved[] = []): Promise<void> {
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
              { id: "w-upcoming", type: "upcoming", size: "2x2", x: 0, y: 0, config: {} },
              { id: "w-pin", type: "pinned", size: "2x2", x: 4, y: 0, config: {} },
              { id: "w-pomo", type: "focus-timer", size: "2x2", x: 6, y: 0, config: {} },
              ...extra.map((w) => ({ ...w, config: {} })),
            ],
          },
        ],
      },
    },
  });
}

type Saved = { id: string; type: string; size: string; x: number; y: number };

async function savedWidgets(): Promise<Saved[]> {
  const [row] = await rest<Array<{ layout_data: { pages: Array<{ widgets: Saved[] }> } }>>(
    "service",
    `dashboard_layouts?workspace_id=eq.${ws}&layout_key=eq.home&select=layout_data`,
  );
  return row?.layout_data.pages[0]?.widgets ?? [];
}

const tile = (page: Page, id: string) => page.locator(`[data-widget-id="${id}"]`);
const kind = (page: Page, type: string) => page.locator(`[data-widget-id][data-kind="${type}"]`);

/** The grid on screen and its cell stride (cell + gap), in px. */
async function grid(page: Page) {
  const box = await page.locator("[data-home-grid]:not([inert] *)").first().boundingBox();
  if (!box) throw new Error("no grid on screen");
  const gap = await page
    .locator("[data-home-grid]:not([inert] *)")
    .first()
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).columnGap) || 0);
  return {
    box,
    stepX: (box.width + gap) / 8,
    stepY: (box.height + gap) / 4,
    /** The centre of a cell span's area on screen. */
    centre(x: number, y: number, w: number, h: number) {
      return {
        x: box.x + x * this.stepX + (w * this.stepX - gap) / 2,
        y: box.y + y * this.stepY + (h * this.stepY - gap) / 2,
      };
    },
  };
}

async function centreOf(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("not on screen");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

async function openEditing(page: Page, extra: Saved[] = []): Promise<void> {
  await seedHome(extra);
  await signInPage(page, me, ws);
  await page.goto("/");
  await expect(tile(page, "w-upcoming")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Edit dashboard" }).click();
  await expect(
    tile(page, "w-upcoming").getByRole("button", { name: "Remove widget" }),
  ).toBeVisible();
}

test("resize and gallery: the corner snaps to offered sizes, with no room it stays", async ({
  page,
}) => {
  await openEditing(page);
  const g = await grid(page);

  // Upcoming offers 2×2, 4×2 and 4×4. Its corner, a little over one cell right: 4×2.
  const corner = tile(page, "w-upcoming").locator("[data-resize-corner]");
  await expect(corner).toBeVisible();
  const start = await centreOf(corner);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + g.stepX * 0.6, start.y, { steps: 4 });
  await page.mouse.move(start.x + g.stepX * 1.4, start.y + 4, { steps: 4 });
  // The tile redraws live at the size, and the size shows in the corner.
  await expect(page.locator("[data-resize-label]")).toHaveText("4×2");
  await expect(tile(page, "w-upcoming")).toHaveAttribute("data-size", "4x2");
  // Two rows further down: 4×4.
  await page.mouse.move(start.x + g.stepX * 1.4, start.y + g.stepY * 2.1, { steps: 6 });
  await expect(page.locator("[data-resize-label]")).toHaveText("4×4");
  await page.mouse.up();
  await expect(page.locator("[data-resize-label]")).toHaveCount(0);
  await expect(tile(page, "w-upcoming")).toHaveAttribute("data-size", "4x4");
  await expect
    .poll(async () => (await savedWidgets()).find((w) => w.id === "w-upcoming")?.size)
    .toBe("4x4");

  // Pinned (2×2, 4×2) can't grow into the Focus timer: No room, and nothing moves.
  const pinCorner = tile(page, "w-pin").locator("[data-resize-corner]");
  const from = await centreOf(pinCorner);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + g.stepX * 1.5, from.y + 4, { steps: 6 });
  await expect(page.locator("[data-resize-label]")).toHaveText("No room for 4×2");
  await expect(tile(page, "w-pin")).toHaveAttribute("data-size", "2x2");
  await page.mouse.up();
  await expect(tile(page, "w-pin")).toHaveAttribute("data-size", "2x2");
  await expect(tile(page, "w-pomo").locator("..")).toHaveCSS("grid-column-start", "7");
  const saved = await savedWidgets();
  expect(saved.find((w) => w.id === "w-pin")).toMatchObject({ size: "2x2", x: 4, y: 0 });
  expect(saved.find((w) => w.id === "w-pomo")).toMatchObject({ size: "2x2", x: 6, y: 0 });

  // Escape mid-resize puts it back.
  const upcomingCorner = await centreOf(corner);
  await page.mouse.move(upcomingCorner.x, upcomingCorner.y);
  await page.mouse.down();
  await page.mouse.move(upcomingCorner.x - g.stepX * 1.6, upcomingCorner.y - g.stepY * 1.6, {
    steps: 6,
  });
  await expect(page.locator("[data-resize-label]")).toHaveText("2×2");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(tile(page, "w-upcoming")).toHaveAttribute("data-size", "4x4");
  // Escape cancelled the resize, not edit mode.
  await expect(
    tile(page, "w-upcoming").getByRole("button", { name: "Remove widget" }),
  ).toBeVisible();
});

test("resize and gallery: the gallery places a widget by click and by drag", async ({ page }) => {
  await openEditing(page);

  // The gallery opens in the expanded view's box, by category.
  await page.getByRole("button", { name: "Add widget" }).click();
  const box = page.getByRole("dialog", { name: "Add a widget" });
  await expect(box).toBeVisible();
  for (const category of ["Tasks", "Calendar", "Across modules", "Extras"]) {
    await expect(box.getByRole("tab", { name: category, exact: true })).toBeVisible();
  }

  // By click: Extras, Weather, Add to this page. It takes the first free 2×1 (HW-41).
  await box.getByRole("tab", { name: "Extras", exact: true }).click();
  await box.getByRole("option", { name: "Weather", exact: true }).click();
  // Its live preview, at the size it will have on this page.
  const preview = box.locator("[data-gallery-preview]");
  await expect(preview).toBeVisible();
  // Layout sizes: edit mode eases the grid's tiles down a hair (a transform).
  const size = (l: Locator) => l.evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight]);
  const [tw, th] = await size(tile(page, "w-upcoming"));
  const [pw, ph] = await size(preview);
  const rowGap = await page
    .locator("[data-home-grid]:not([inert] *)")
    .first()
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).rowGap) || 0);
  // As wide as the 2×2 Upcoming, one row of it high.
  expect(Math.abs((pw ?? 0) - (tw ?? 0))).toBeLessThan(2);
  expect(Math.abs((ph ?? 0) - ((th ?? 0) - rowGap) / 2)).toBeLessThan(2);
  await box.getByRole("button", { name: "Add to this page" }).click();
  await expect(box).toBeHidden();
  await expect(kind(page, "weather")).toHaveCount(1);
  await expect(kind(page, "weather").locator("..")).toHaveCSS("grid-column-start", "3");
  await expect(kind(page, "weather").locator("..")).toHaveCSS("grid-row-start", "1");

  // Search finds across categories, each with its category.
  await page.getByRole("button", { name: "Add widget" }).click();
  await box.getByRole("searchbox", { name: "Search widgets" }).fill("count");
  await expect(box.getByRole("option", { name: "Countdown", exact: true })).toContainText("Extras");

  // By drag: Countdown's preview, dropped on the empty cells at the bottom right.
  await box.getByRole("option", { name: "Countdown", exact: true }).click();
  const g = await grid(page);
  const grab = await centreOf(box.locator("[data-gallery-preview]"));
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + 20, grab.y + 20, { steps: 4 });
  // The box gets out of the way while the widget is held.
  await expect(box).toBeHidden();
  // Countdown is held at its 2×1 (HW-42).
  const drop = g.centre(6, 2, 2, 1);
  await page.mouse.move(drop.x, drop.y, { steps: 12 });
  await page.mouse.up();
  await expect(kind(page, "countdown")).toHaveCount(1);
  await expect(kind(page, "countdown").locator("..")).toHaveCSS("grid-column-start", "7");
  await expect(kind(page, "countdown").locator("..")).toHaveCSS("grid-row-start", "3");
  // The saved Pinned tile is written back as Hub, its replacement (HW-30).
  await expect
    .poll(async () => (await savedWidgets()).map((w) => w.type).sort())
    .toEqual(["countdown", "focus-timer", "hub", "upcoming", "weather"]);
});

test("resize and gallery: a widget that needs agents waits while they're off", async ({ page }) => {
  // This workspace has agents off: the Board is kept but not shown at rest,
  // drawn in edit mode (so its cells read as taken), and not offered.
  await openEditing(page, [{ id: "w-board", type: "board", size: "4x2", x: 0, y: 2 }]);
  await expect(tile(page, "w-board")).toBeVisible();
  await page.getByRole("button", { name: "Add widget" }).click();
  const gallery = page.getByRole("dialog", { name: "Add a widget" });
  await gallery.getByRole("searchbox", { name: "Search widgets" }).fill("board");
  await expect(gallery.getByRole("option")).toHaveCount(0);
  await expect(gallery.getByText("No widget by that name")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(gallery).toHaveCount(0);

  await page.getByRole("button", { name: "Done" }).click();
  await expect(tile(page, "w-board")).toHaveCount(0);
  await expect(tile(page, "w-upcoming")).toBeVisible();
  // Its cells stay its own.
  expect((await savedWidgets()).map((w) => w.type).sort()).toEqual([
    "board",
    "focus-timer",
    "pinned",
    "upcoming",
  ]);
});

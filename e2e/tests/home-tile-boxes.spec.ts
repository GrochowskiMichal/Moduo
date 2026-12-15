import { expect, test } from "@playwright/test";

import { TILE_BOXES } from "../../apps/app/src/features/dashboard/kit/tile-boxes";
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
 * Home widgets HW-2: the seven tile boxes the fit check uses
 * (`kit/tile-boxes.ts`) are the real grid's, measured in the app, not the
 * widget studio's formula. This opens Home in each of the seven windows and
 * measures the 8×4 grid (its cells and `--panel-gap`, inside the app's own
 * chrome), then checks every size's box against the table. When the chrome
 * changes, this fails and prints the new table.
 *   scripts/agent/e2e.sh tests/home-tile-boxes.spec.ts
 * It uses a person of its own (home-fit@moduo.local) in a workspace it makes
 * and removes, so nobody's Home changes.
 */

test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const WHO = { email: "home-fit@moduo.local", password: "localhomefit", name: "Fia Fit" };

let me: Session;
let ws: string;

async function ensurePerson(who: typeof WHO): Promise<Session> {
  const { url, service } = stackKeys();
  const admin = {
    apikey: service,
    Authorization: `Bearer ${service}`,
    "Content-Type": "application/json",
  };
  const list = await fetch(`${url}/auth/v1/admin/users?per_page=1000`, { headers: admin });
  const users = ((await list.json()) as { users: Array<{ id: string; email: string }> }).users;
  let user = users.find((u) => u.email === who.email);
  if (!user) {
    const created = await fetch(`${url}/auth/v1/admin/users`, {
      method: "POST",
      headers: admin,
      body: JSON.stringify({
        email: who.email,
        email_confirm: true,
        user_metadata: { full_name: who.name, display_name: who.name },
      }),
    });
    user = (await created.json()) as { id: string; email: string };
  }
  setLocalPassword(user.id, who.password);
  await rest("service", `profiles?id=eq.${user.id}`, {
    method: "PATCH",
    body: { display_name: who.name },
  });
  return signIn(who);
}

test.beforeAll(async () => {
  me = await ensurePerson(WHO);
  await rest("service", `workspaces?owner_id=eq.${me.user.id}&deleted_at=is.null`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
  const [created] = await rest<Array<{ id: string }>>(me, "workspaces", {
    method: "POST",
    body: { name: `Home fit ${runTag()}`, owner_id: me.user.id },
  });
  ws = created.id;
});

test.afterAll(async () => {
  if (!ws) return;
  await rest("service", `dashboard_layouts?workspace_id=eq.${ws}`, { method: "DELETE" });
  await rest("service", `workspaces?id=eq.${ws}`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
});

test("the seven windows' tile boxes are the real grid's", async ({ page }) => {
  await signInPage(page, me, ws);
  const measured: Record<string, { cell: { width: number; height: number }; gap: number }> = {};
  for (const win of TILE_BOXES) {
    await page.setViewportSize({ width: win.window.width, height: win.window.height });
    if (page.url() === "about:blank") await page.goto("/");
    const grid = page.locator("[data-home-grid]:visible").first();
    await grid.waitFor({ state: "visible", timeout: 60_000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    const m = await grid.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const gap = Number.parseFloat(getComputedStyle(el).columnGap) || 0;
      return { width: r.width, height: r.height, gap };
    });
    measured[`${win.window.width}x${win.window.height}`] = {
      cell: { width: (m.width - 7 * m.gap) / 8, height: (m.height - 3 * m.gap) / 4 },
      gap: m.gap,
    };
  }
  const table = Object.fromEntries(
    Object.entries(measured).map(([k, v]) => [
      k,
      {
        cell: {
          width: Math.round(v.cell.width * 100) / 100,
          height: Math.round(v.cell.height * 100) / 100,
        },
        gap: v.gap,
      },
    ]),
  );
  console.log(`Home grid cells per window:\n${JSON.stringify(table, null, 2)}`);
  for (const win of TILE_BOXES) {
    const got = measured[`${win.window.width}x${win.window.height}`];
    expect(
      Math.abs(got.cell.width - win.cell.width),
      `${win.window.width}: cell width`,
    ).toBeLessThan(1);
    expect(
      Math.abs(got.cell.height - win.cell.height),
      `${win.window.width}: cell height`,
    ).toBeLessThan(1);
    expect(got.gap, `${win.window.width}: gap`).toBe(win.gap);
  }
});

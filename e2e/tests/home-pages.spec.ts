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
 * HW-6 · "scope and when" (AC9, H7 b, H36 b, H86 a, H87 a), on the real app
 * against the local stack: Home opens on the page whose "when" matches and says
 * why by the dots; the page's name by the dots opens the Page box in edit mode,
 * Esc closes it back to the name, and adding a page opens it on the search.
 *   bun run local:up && bun run env:local
 *   scripts/agent/e2e.sh tests/home-pages.spec.ts
 * It uses a person of its own (home-pages@moduo.local) in a workspace it makes
 * and removes, so nobody's Home or data changes.
 */

test.use({ locale: "en-US", timezoneId: "UTC", viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const WHO = { email: "home-pages@moduo.local", password: "localhomepages", name: "Pia Pages" };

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
  const tag = runTag();
  await rest("service", `workspaces?owner_id=eq.${me.user.id}&deleted_at=is.null`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
  const [created] = await rest<Array<{ id: string }>>(me, "workspaces", {
    method: "POST",
    body: { name: `Home pages ${tag}`, owner_id: me.user.id },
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

const hhmm = (d: Date) =>
  `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;

/** Two pages; the second, Plan, has a "when" around now (every day, UTC). */
async function seedHome(): Promise<void> {
  const now = Date.now();
  const when = {
    kind: "times",
    days: [1, 2, 3, 4, 5, 6, 7],
    from: hhmm(new Date(now - 60 * 60_000)),
    to: hhmm(new Date(now + 60 * 60_000)),
  };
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
            widgets: [{ id: "w-notes", type: "notes", size: "2x2", x: 0, y: 0, config: {} }],
          },
          {
            id: "p2",
            name: "Plan",
            when,
            widgets: [{ id: "w-pin", type: "pinned", size: "2x2", x: 0, y: 0, config: {} }],
          },
        ],
      },
    },
  });
}

async function savedPages(): Promise<Array<{ id: string; name?: string }>> {
  const [row] = await rest<Array<{ layout_data: { pages: Array<{ id: string; name?: string }> } }>>(
    "service",
    `dashboard_layouts?workspace_id=eq.${ws}&layout_key=eq.home&select=layout_data`,
  );
  return row?.layout_data.pages ?? [];
}

const dot = (page: Page, name: RegExp) => page.getByRole("tab", { name });

test("scope and when: Home opens on the page whose when matches, and says why", async ({
  page,
}) => {
  await seedHome();
  await signInPage(page, me, ws);
  await page.goto("/");
  await expect(page.locator('[data-widget-id="w-pin"]:not([inert] *)')).toBeVisible({
    timeout: 30_000,
  });
  await expect(dot(page, /^Plan, page 2 of 2$/)).toHaveAttribute("aria-selected", "true");
  // The name and the reason by the dots (H87 a), then only the ring stays.
  await expect(page.getByRole("status").filter({ hasText: /^Plan, / })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /^Plan, / })).toHaveCount(0, {
    timeout: 5_000,
  });
  // A dot's name on hover (H7 b).
  await dot(page, /page 1 of 2$/).hover();
  await expect(dot(page, /page 1 of 2$/)).toContainText("Page 1");
});

test("scope and when: the Page box opens from the page's name, Esc closes it back to the name", async ({
  page,
}) => {
  await seedHome();
  await signInPage(page, me, ws);
  await page.goto("/");
  await expect(dot(page, /^Plan, page 2 of 2$/)).toHaveAttribute("aria-selected", "true", {
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Edit dashboard" }).click();

  const name = page.locator("[data-page-name]");
  await name.click();
  const box = page.getByRole("dialog", { name: "This page" });
  await expect(box).toBeVisible();
  // Above the bottom bar, at the page's left (the `pagebox` frame).
  const boxRect = await box.boundingBox();
  const nameRect = await name.boundingBox();
  expect(boxRect && nameRect && boxRect.y + boxRect.height <= nameRect.y).toBeTruthy();

  const field = box.getByLabel("Name");
  await field.fill("Morning plan");
  await expect.poll(async () => (await savedPages())[1]?.name).toBe("Morning plan");
  await expect(name).toHaveText("Morning plan");

  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(name).toBeFocused();
  // Still editing: Esc closed the box, not edit mode.
  await expect(page.getByRole("button", { name: "Done" })).toBeVisible();

  // A new page opens the box on what it's about.
  await page.getByRole("button", { name: "Add page" }).click();
  await expect(box).toBeVisible();
  await expect(box.getByRole("combobox")).toBeFocused();
  await expect(dot(page, /page 3 of 3$/)).toHaveAttribute("aria-selected", "true");
  await box.getByRole("option", { name: "Nothing: a plain page" }).click();
  await expect(box.getByRole("combobox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
});

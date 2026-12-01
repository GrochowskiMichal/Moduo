import { expect, test } from "@playwright/test";

/**
 * Tasks Board — visual regression (TV-U1, TV-U11). One card width per density
 * (296 / 280 / 264 px), the kit card with its status icon, tint selection,
 * faded done cards, the board's one "N completed · Show" (MOD-148; "N older
 * completed · Show" in "7 days"), the folded Backlog
 * button (53b), a project's own statuses (53a), sections, lanes (85) and the
 * Detailed card with its description preview (AC4.2, AC7.4, AC11.6), under
 * every density × radius, every surface, the tints on Dark and every accent.
 *
 * Baselines are captured by a human, never by an agent (DESIGN_SYSTEM §5):
 *   bun run storybook
 *   bunx playwright test --project=visual tests/visual/tasks-board.spec.ts --update-snapshots
 */

const STORIES = [
  "by-status",
  "recent-completed",
  "by-bucket",
  "project-statuses",
  "by-section",
  "lanes-by-assignee",
  "detailed-with-description",
];
const DENSITIES = ["comfortable", "compact", "dense"] as const;
const RADII = ["sharp", "soft", "round"] as const;
const SURFACES = ["black", "dark", "light"] as const;
const TINTS = ["sand", "rust", "olive", "forest", "teal", "slate", "indigo", "plum"] as const;
const ACCENTS = ["pink", "violet", "blue", "green", "amber", "red", "teal", "mono"] as const;

async function snap(
  page: import("@playwright/test").Page,
  story: string,
  globals: string,
  name: string,
) {
  await page.goto(
    `/iframe.html?id=tasks-taskboardview--${story}&viewMode=story&globals=${globals}`,
  );
  const root = page.locator("#storybook-root, #root").first();
  await root.waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(150);
  await expect(page).toHaveScreenshot(`${name}.png`, { animations: "disabled" });
}

test.describe("tasks board — visual snapshots", () => {
  for (const story of STORIES) {
    test(`tasks-board-${story}`, async ({ page }) => {
      await snap(page, story, "surface:dark", `tasks-board-${story}`);
    });
  }
  for (const density of DENSITIES) {
    for (const radius of RADII) {
      test(`tasks-board-${density}-${radius}`, async ({ page }) => {
        await snap(
          page,
          "by-status",
          `surface:dark;density:${density};radius:${radius}`,
          `tasks-board-${density}-${radius}`,
        );
      });
    }
  }
  for (const surface of SURFACES) {
    test(`tasks-board-surface-${surface}`, async ({ page }) => {
      await snap(page, "by-status", `surface:${surface}`, `tasks-board-surface-${surface}`);
    });
  }
  for (const tint of TINTS) {
    test(`tasks-board-tint-${tint}`, async ({ page }) => {
      await snap(page, "by-status", `surface:dark;tint:${tint}`, `tasks-board-tint-${tint}`);
    });
  }
  for (const accent of ACCENTS) {
    test(`tasks-board-accent-${accent}`, async ({ page }) => {
      await snap(
        page,
        "by-status",
        `surface:dark;accent:${accent}`,
        `tasks-board-accent-${accent}`,
      );
    });
  }
});

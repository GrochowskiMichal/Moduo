import { expect, test } from "@playwright/test";

/**
 * Tasks List rows — visual regression (TV-U1: U1-1, U1-2, U1-3, U1-5). The row
 * anatomy (fixed columns, quiet counts, the priority glyph, done rows, the
 * list's one "N completed · Show" line, "N older completed · Show" in "7 days", MOD-148)
 * under every density and radius, every surface, the tints on Dark, and a spread of accents.
 *
 * Baselines are captured by a human, never by an agent (DESIGN_SYSTEM §5):
 *   bun run storybook
 *   bunx playwright test --project=visual tests/visual/tasks-list.spec.ts --update-snapshots
 * Relative dates ("Today", weekdays) follow the wall clock, so recapture
 * rather than trusting a diff taken on another day.
 */

const STORIES = [
  "single-bucket",
  "all-by-bucket",
  "all-flat",
  "completed-all",
  "with-energy",
  "read-only",
  // TV-U10 (AC11.2, AC3.1, AC1.16): Detailed with handles, status names and
  // sortable headers; a project by section; a late row.
  "detailed-rows",
  "by-section",
  "late-row",
  // MOD-148: a mostly finished project by section, Hidden and 7 days (new:
  // their first baselines are a human capture too).
  "by-section-mostly-done",
  "by-section-seven-days",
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
  await page.goto(`/iframe.html?id=tasks-tasklistview--${story}&viewMode=story&globals=${globals}`);
  const root = page.locator("#storybook-root, #root").first();
  await root.waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(150);
  await expect(page).toHaveScreenshot(`${name}.png`, { animations: "disabled" });
}

test.describe("tasks list — visual snapshots", () => {
  for (const story of STORIES) {
    test(`tasks-list-${story}`, async ({ page }) => {
      await snap(page, story, "surface:dark", `tasks-list-${story}`);
    });
  }
  // Both presets at every density (AC11.2): the heights are Density's.
  for (const density of DENSITIES) {
    test(`tasks-list-detailed-${density}`, async ({ page }) => {
      await snap(
        page,
        "detailed-rows",
        `surface:dark;density:${density}`,
        `tasks-list-detailed-${density}`,
      );
    });
  }
  for (const density of DENSITIES) {
    for (const radius of RADII) {
      test(`tasks-list-${density}-${radius}`, async ({ page }) => {
        await snap(
          page,
          "all-by-bucket",
          `surface:dark;density:${density};radius:${radius}`,
          `tasks-list-${density}-${radius}`,
        );
      });
    }
  }
  for (const surface of SURFACES) {
    test(`tasks-list-surface-${surface}`, async ({ page }) => {
      await snap(page, "single-bucket", `surface:${surface}`, `tasks-list-surface-${surface}`);
    });
  }
  for (const tint of TINTS) {
    test(`tasks-list-tint-${tint}`, async ({ page }) => {
      await snap(page, "single-bucket", `surface:dark;tint:${tint}`, `tasks-list-tint-${tint}`);
    });
  }
  for (const accent of ACCENTS) {
    test(`tasks-list-accent-${accent}`, async ({ page }) => {
      await snap(
        page,
        "single-bucket",
        `surface:dark;accent:${accent}`,
        `tasks-list-accent-${accent}`,
      );
    });
  }
});

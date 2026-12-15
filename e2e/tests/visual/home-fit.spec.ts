import { expect, type Page, test } from "@playwright/test";

import { fitCheck } from "../../../apps/app/src/features/dashboard/kit/fit-check";
import {
  FIT_STORIES,
  FIT_STORY_PREFIX,
} from "../../../apps/app/src/features/dashboard/kit/fit-stories";

/**
 * Home widgets · "<widget> fits everywhere" (specs/home-widgets.md AC3, HW-2).
 * Every widget ships one "Home fit/<Widget>" story per size; each story draws
 * the widget at that size in all seven windows, at every density, with the
 * title row on and off (`FitMatrix`). This opens each story and runs the
 * studio's DOM check over every tile (`fitCheck`, ported from the widget
 * studio's `check()` and `keepCheck()`): nothing cut off, no text under 11 px,
 * no row taller than its text, no "1 more", no number, time or label clipped.
 * The visual project, not `bun run verify`:
 *   bun run --cwd apps/storybook dev --port <free port> --no-open --ci
 *   STORYBOOK_URL=http://127.0.0.1:<port> bunx playwright test --project=visual tests/visual/home-fit.spec.ts
 */

async function openStory(page: Page, id: string): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript({ content: `window.__fitCheck = ${fitCheck.toString()};` });
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  await page.locator("[data-fit-tile]").first().waitFor({ state: "attached" });
  // The check measures text: wait for the fonts, then a frame for layout.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  });
  return errors;
}

test.describe("Home widgets fit everywhere", () => {
  test("every Home fit story in Storybook is checked here", async ({ request }) => {
    const index = (await (await request.get("/index.json")).json()) as {
      entries: Record<string, { id: string; type: string }>;
    };
    const inStorybook = Object.values(index.entries)
      .filter((e) => e.type === "story" && e.id.startsWith(FIT_STORY_PREFIX))
      .map((e) => e.id)
      .sort();
    const listed = FIT_STORIES.flatMap((w) => w.stories).sort();
    expect(inStorybook).toEqual(listed);
  });

  for (const widget of FIT_STORIES) {
    test(`${widget.name} fits everywhere`, async ({ page }) => {
      test.setTimeout(120_000);
      for (const id of widget.stories) {
        const errors = await openStory(page, id);
        const results = await page.$$eval("[data-fit-tile]", (tiles) =>
          tiles.map((tile) => ({
            label: tile.getAttribute("data-fit-tile") ?? "",
            // biome-ignore lint/suspicious/noExplicitAny: the check is put on window by the init script
            ...(window as any).__fitCheck(tile),
          })),
        );
        expect(results.length, `${id} draws tiles`).toBeGreaterThan(0);
        const bad = results.filter(
          (r) => r.cut || r.small || r.loose || r.oneMore || r.keepCut || r.blank,
        );
        expect(bad, `${id}: tiles that don't fit`).toEqual([]);
        expect(errors, `${id}: page errors`).toEqual([]);
      }
    });
  }
});

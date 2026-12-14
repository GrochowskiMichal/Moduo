import { writeFileSync } from "node:fs";

import { type Page, test } from "@playwright/test";

/**
 * Native parity (specs/native-foundation.md NF-32): measures every ported primitive's Storybook
 * story at the three densities, for comparison with the native gallery's own measurements
 * (apps/native/crates/ui/tests/parity.rs). Local/manual, never CI:
 *   PARITY_OUT=/tmp/storybook.json bunx playwright test --project=visual tests/visual/native-parity.spec.ts
 * Each `[data-slot]` element's first copy per density: its box, radius, font size and weight,
 * line height and padding. A story without a Densities export is read once, as "comfortable".
 */

const FILES = [
  "button",
  "icon-button",
  "input",
  "textarea",
  "checkbox",
  "switch",
  "segmented-control",
  "select",
  "badge",
  "kbd",
  "radio-group",
  "chip",
  "avatar",
  "row",
  "nav-row",
  "group-header",
  "property-row",
  "meta-count",
  "collection-header",
  "toolbar",
  "filter-bar",
  "display-menu",
  "date-field",
  "progress",
  "empty-state",
  "feed",
  "item-card",
  "eyebrow",
  "label",
  "separator",
  "skeleton",
  "complete-toggle",
  "detail-title",
  "command",
  "dropdown-menu",
  "popover",
  "tooltip",
  "dialog",
  "alert-dialog",
  "sheet",
  "sonner",
  "calendar",
  "context-menu",
  "drag-visuals",
  "resizable",
  "icon",
];

/** Stories outside components/ui, by story id prefix (NV-5: the Tasks primitives' twins). */
const STORY_IDS = ["features-tasks-primitives", "components-tag-chip"];

type Box = Record<string, number | string>;

async function measure(page: Page, scope: string): Promise<Record<string, Box>> {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel) ?? document.querySelector("#storybook-root");
    const out: Record<string, Box> = {};
    if (!root) return out;
    for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-slot]"))) {
      const slot = el.dataset.slot!;
      if (out[slot]) continue;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      out[slot] = {
        h: Math.round(r.height * 10) / 10,
        w: Math.round(r.width * 10) / 10,
        radius: s.borderTopLeftRadius,
        font: s.fontSize,
        weight: s.fontWeight,
        line: s.lineHeight,
        padX: s.paddingLeft,
        padY: s.paddingTop,
        gap: s.columnGap,
      };
    }
    return out;
  }, scope);
}

test("measure ported primitives in Storybook", async ({ page }) => {
  test.setTimeout(600_000);
  const result: Record<string, Record<string, Record<string, Box>>> = {};
  const stories = [
    ...FILES.map((file) => ({ file, id: `components-ui-${file}` })),
    ...STORY_IDS.map((id) => ({ file: id, id })),
  ];
  for (const { file, id } of stories) {
    for (const story of ["densities", "default"]) {
      const res = await page.goto(`/iframe.html?id=${id}--${story}&viewMode=story`);
      if (!res?.ok()) continue;
      const root = page.locator("#storybook-root");
      try {
        await root.locator("*").first().waitFor({ state: "attached", timeout: 4000 });
      } catch {
        continue;
      }
      if (await page.getByText("Couldn't find story").count()) continue;
      await page.waitForTimeout(150);
      const byDensity: Record<string, Record<string, Box>> = {};
      if (story === "densities") {
        for (const d of ["comfortable", "compact", "dense"]) {
          byDensity[d] = await measure(page, `[data-testid=density-${d}]`);
        }
      } else {
        byDensity.comfortable = await measure(page, "#storybook-root");
      }
      if (Object.values(byDensity).some((m) => Object.keys(m).length > 0)) {
        result[file] = byDensity;
        break;
      }
    }
  }
  writeFileSync(process.env.PARITY_OUT ?? "storybook-parity.json", JSON.stringify(result, null, 2));
});

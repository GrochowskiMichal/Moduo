import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { loadScenes } from "../../scripts/parity/scenes";
import { captureScene, parityUse, pngSize, webShotPath } from "./web";

/**
 * The web side of the parity check (specs/native-visual-parity.md, NV-2): the
 * real app, signed in as the parity person on the LOCAL stack, the clock
 * frozen, plays every scene of e2e/parity/scenes.json and saves
 * .parity/web/<scene>.png at the scenes' window (1280×840, scale 2, dark).
 * NV-4 diffs these against the native app's pictures. Seed first:
 *   bun run local:up && bun run parity:seed
 *   scripts/agent/e2e.sh --project=parity
 */

const file = loadScenes();

test.use(parityUse(file));
// One person, one workspace: scenes play one at a time.
test.describe.configure({ mode: "serial" });

for (const scene of file.scenes) {
  test(`captures ${scene.id}`, async ({ page }) => {
    const out = await captureScene(page, file, scene);
    expect(out).toBe(webShotPath(scene.id));
    expect(pngSize(readFileSync(out))).toEqual({
      width: file.window.width * file.window.scale,
      height: file.window.height * file.window.scale,
    });
  });
}

test("a static scene gives the identical PNG twice", async ({ browser }) => {
  const scene = file.scenes.find((s) => s.id === "inbox-list");
  expect(scene, "scenes.json has the static inbox-list scene").toBeTruthy();
  const shots: Buffer[] = [];
  for (let run = 0; run < 2; run++) {
    const context = await browser.newContext(parityUse(file));
    const page = await context.newPage();
    shots.push(readFileSync(await captureScene(page, file, scene!, { suffix: `run${run}` })));
    await context.close();
  }
  expect(shots[0]!.equals(shots[1]!), "the two runs' PNGs differ").toBe(true);
});

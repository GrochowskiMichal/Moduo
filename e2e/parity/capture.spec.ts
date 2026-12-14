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
// `bun run parity --scene <id>` captures only the scenes it names (comma-separated).
const only = (process.env.PARITY_SCENES ?? "").split(",").filter(Boolean);
const scenes = only.length ? file.scenes.filter((s) => only.includes(s.id)) : file.scenes;

test.use(parityUse(file));
// One person, one workspace: scenes play one at a time (the project runs one worker). Not
// serial: one scene's failure must not skip the rest, the report names each missing picture.
test.describe.configure({ mode: "default" });

for (const scene of scenes) {
  test(`captures ${scene.id}`, async ({ page }) => {
    const out = await captureScene(page, file, scene);
    expect(out).toBe(webShotPath(scene.id));
    expect(pngSize(readFileSync(out))).toEqual({
      width: (scene.window ?? file.window).width * file.window.scale,
      height: (scene.window ?? file.window).height * file.window.scale,
    });
  });
}

test("a static scene gives the identical PNG twice", async ({ browser }) => {
  test.skip(only.length > 0 && !only.includes("inbox-list"), "not one of the scenes asked for");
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

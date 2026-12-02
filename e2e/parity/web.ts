// The web player of the parity scenes (specs/native-visual-parity.md, NV-2).
// It signs in as the parity person (scripts/parity/fixture.ts), freezes the
// clock at scenes.json's "now" in its timezone, sets the scene's look, opens
// `web.path`, plays `web.steps` and saves the whole window to
// .parity/web/<scene>.png, the picture NV-4 diffs against the native app's.
//
// What keeps two runs pixel-identical: the fixed clock and zone, reduced motion
// (the OS setting and the app's own `motion` preference), screenshots with
// animations disabled and the caret hidden, no pointer over anything unless the
// scene hovers, and a wait until the Tasks store has settled (no skeleton, no
// `aria-busy`, fonts loaded, the network quiet).

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { type BrowserContextOptions, expect, type Locator, type Page } from "@playwright/test";

import { PARITY_FIXTURE, PARITY_USER, PARITY_WORKSPACE_ID } from "../../scripts/parity/fixture";
import {
  resolveWebPath,
  type Scene,
  type ScenesFile,
  type Step,
} from "../../scripts/parity/scenes";
import { signIn, signInPage } from "../tests/support/local-stack";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const WEB_OUT = path.join(ROOT, ".parity/web");

/** Where a scene's web picture goes; a suffixed extra shot (a repeat run) goes beside, in repeat/, out of the diff's way. */
export function webShotPath(id: string, suffix?: string): string {
  return suffix
    ? path.join(WEB_OUT, "repeat", `${id}.${suffix}.png`)
    : path.join(WEB_OUT, `${id}.png`);
}

const failedTreePath = (id: string) => path.join(WEB_OUT, `${id}.failed.aria.yml`);

/** The browser context every scene plays in: the scenes' window, zone and dark look. */
export function parityUse(file: ScenesFile): BrowserContextOptions {
  return {
    viewport: { width: file.window.width, height: file.window.height },
    deviceScaleFactor: file.window.scale,
    colorScheme: "dark",
    reducedMotion: "reduce",
    timezoneId: file.timezone,
    locale: "en-US",
  };
}

/** A PNG's pixel size, read from its IHDR chunk. */
export function pngSize(png: Buffer): { width: number; height: number } {
  if (png.subarray(1, 4).toString("ascii") !== "PNG") throw new Error("not a PNG");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

// The app's own names for a look: scenes.json's "default" radius is the app's
// default (lib/appearance.ts DEFAULT_APPEARANCE).
const RADIUS: Record<string, string> = { default: "soft" };

/** Opens and plays one scene, saves its picture, returns the picture's path. */
export async function captureScene(
  page: Page,
  file: ScenesFile,
  scene: Scene,
  opts: { suffix?: string } = {},
): Promise<string> {
  // `bun run parity --sweep` plays every scene in each look of the list (PARITY_LOOK).
  const lookName = process.env.PARITY_LOOK || scene.look;
  const look = file.looks[lookName];
  if (!look) throw new Error(`Scene ${scene.id} names an unknown look "${lookName}".`);
  // A scene may bring its own window (a narrow centre, NV-9).
  await page.setViewportSize(scene.window ?? file.window);
  const session = await signIn(PARITY_USER);
  await signInPage(page, session, PARITY_WORKSPACE_ID);
  const appearance = {
    theme: look.theme,
    density: look.density,
    radius: RADIUS[look.radius] ?? look.radius,
  };
  // No analytics prompt over the scene: the parity person has answered it.
  await page.addInitScript(
    (key) => window.localStorage.setItem(key, "denied"),
    `moduo:consent:${session.user.id}`,
  );
  // Notes makes its welcome note on a first visit (a flag per browser): the parity person has
  // had it, so /notes shows the same empty module every run (the seed wipes a stray note).
  await page.addInitScript(
    (key) => window.localStorage.setItem(key, "done"),
    `moduo:notes:welcome-seeded:v1:${PARITY_WORKSPACE_ID}`,
  );
  await page.addInitScript((a) => {
    const merge = (key: string, value: Record<string, unknown>) => {
      let prev: Record<string, unknown> = {};
      try {
        prev = JSON.parse(window.localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
      } catch {
        prev = {};
      }
      window.localStorage.setItem(key, JSON.stringify({ ...prev, ...value }));
    };
    merge("moduo.appearance", a);
    merge("moduo.preferences", { motion: "reduced" });
  }, appearance);
  await page.clock.setFixedTime(new Date(file.now));

  // A loading scene: the Tasks reads never answer, so the page stays mid-load.
  const holding = scene.web.steps[0]?.do === "hold";
  if (holding) await page.route(TASKS_READS, () => undefined /* held: never answered */);
  await page.goto(resolveWebPath(scene.web.path));
  try {
    await settle(page, holding);
    for (const step of scene.web.steps) {
      await play(page, step);
      await settle(page, holding);
    }
    await restPointer(page, scene);
    await settle(page, holding);
  } catch (error) {
    // What the page held when a step failed: the roles and names to fix the recipe with.
    mkdirSync(WEB_OUT, { recursive: true });
    const tree = await page
      .locator("body")
      .ariaSnapshot()
      .catch(() => "");
    writeFileSync(failedTreePath(scene.id), tree);
    throw error;
  }
  const out = webShotPath(scene.id, opts.suffix);
  mkdirSync(path.dirname(out), { recursive: true });
  rmSync(failedTreePath(scene.id), { force: true });
  await page.screenshot({ path: out, animations: "disabled", caret: "hide", scale: "device" });
  writeFileSync(regionsPath(out), JSON.stringify(await measureRegions(page), null, 2));
  return out;
}

/** Where a picture's region boxes go: beside it, `<scene>.regions.json`. */
export function regionsPath(png: string): string {
  return png.replace(/\.png$/, ".regions.json");
}

/**
 * The scene's regions as the web app lays them out (logical px), for the diff (NV-4): the top
 * bar, the left panel (rail), the centre, the right panel (detail) and the bottom bar. A region
 * the page doesn't show is left out.
 */
async function measureRegions(page: Page): Promise<Record<string, Box>> {
  return page.evaluate(() => {
    const box = (el: Element | null | undefined) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0
        ? { x: r.x, y: r.y, width: r.width, height: r.height }
        : null;
    };
    // A panel's card is its wrapper's first child (the wrapper adds the gutter).
    const card = (sel: string) => {
      const el = document.querySelector(sel);
      return box(el?.firstElementChild ?? el);
    };
    const mains = Array.from(document.querySelectorAll("main"));
    const main = mains.sort(
      (a, b) =>
        b.getBoundingClientRect().width * b.getBoundingClientRect().height -
        a.getBoundingClientRect().width * a.getBoundingClientRect().height,
    )[0];
    const out: Record<string, { x: number; y: number; width: number; height: number } | null> = {
      topbar: box(document.querySelector('nav[aria-label="Workspace navigation"]')),
      rail: card('aside[data-side="left"]'),
      centre: box(main?.firstElementChild ?? main),
      detail: card('aside[data-side="right"]'),
      bottombar: box(document.querySelector('[data-slot="global-bottom-bar"]')?.parentElement),
      // The view header's toolbar row (plan-view-header.tsx), the title's parent.
      header: box(document.querySelector('[data-slot="plan-title"]')?.parentElement),
    };
    return Object.fromEntries(Object.entries(out).filter(([, b]) => b)) as Record<
      string,
      { x: number; y: number; width: number; height: number }
    >;
  });
}

type Box = { x: number; y: number; width: number; height: number };

/** The Tasks store's reads (lib/runtime.web.tasks.ts): a loading scene holds them. */
const TASKS_READS = /\/rest\/v1\/(tasks|buckets)\?/;

/**
 * Waits until the page is at rest: no skeleton or busy region, fonts in, network quiet. A held
 * scene (`holding`) waits for its skeleton instead.
 */
async function settle(page: Page, holding = false): Promise<void> {
  await page.waitForLoadState("domcontentloaded");
  await page
    .waitForLoadState("networkidle", { timeout: holding ? 2_000 : 5_000 })
    .catch(() => undefined /* a live socket or poll never idles; the checks below still hold */);
  if (!holding)
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  await page.waitForTimeout(300);
}

/** Leaves the pointer where the scene wants it: over its hover target, else over nothing. */
async function restPointer(page: Page, scene: Scene): Promise<void> {
  if (scene.hover) {
    await target(page, scene.hover).hover();
    return;
  }
  await page.mouse.move(-10, -10);
}

const LAYOUT_LABEL = { list: "List view", board: "Board view", timeline: "Timeline view" } as const;

async function play(page: Page, step: Step): Promise<void> {
  switch (step.do) {
    case "layout": {
      const radio = page.getByRole("radio", { name: LAYOUT_LABEL[step.layout!] });
      if ((await radio.getAttribute("aria-checked")) !== "true") await radio.click();
      await expect(radio).toHaveAttribute("aria-checked", "true");
      return;
    }
    case "fold": {
      await groupHeader(page, step.group!).click();
      return;
    }
    case "scroll": {
      await scrollTo(page, step);
      return;
    }
    case "open": {
      await openSurface(page, step);
      return;
    }
    case "hover": {
      await target(page, step.target!).hover();
      return;
    }
    case "hold":
      return; // set before the page opened (TASKS_READS)
    default:
      // place, select and module are the web path's job (?place=, ?id=, the route).
      throw new Error(`The web player plays "${step.do}" through web.path, not as a step.`);
  }
}

function groupHeader(page: Page, label: string): Locator {
  return page.getByRole("button", { name: new RegExp(`^${escapeRe(label)}\\b`) }).first();
}

/** Where a scroll step can go: a region's named part, as the page names it. */
const SCROLL_TARGETS: Record<string, (page: Page) => Locator> = {
  comments: (page) => page.getByRole("region", { name: "Comments and activity" }),
};

async function scrollTo(page: Page, step: Step): Promise<void> {
  const to = SCROLL_TARGETS[step.to!];
  if (!to) throw new Error(`The web player has no scroll target "${step.to}".`);
  // Instant and to the top of the part, so the scroll box lands in one place every run.
  await to(page).evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
}

/** The row of a seeded task, found by its title (the row's own button). */
function row(page: Page, handle: string): Locator {
  const task = PARITY_FIXTURE.tasks.find((t) => t.handle === handle);
  if (!task) throw new Error(`The parity seed has no task ${handle}.`);
  return page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: task.title, exact: true }) })
    .first();
}

/** How each surface opens on the web, and what shows it is open. */
const SURFACES: Record<string, (page: Page, step: Step) => Promise<Locator>> = {
  "row-menu": async (page, step) => {
    await row(page, step.task!).click({ button: "right" });
    return page.getByRole("menu");
  },
  "status-picker": async (page, step) => {
    await row(page, step.task!).locator('[data-slot="row-status"]').click({ button: "right" });
    return page.getByRole("menu");
  },
  "date-picker": async (page, step) => {
    await row(page, step.task!)
      .getByRole("button", { name: /^Due( |$)/ })
      .click();
    return page.getByRole("dialog");
  },
  "filter-menu": async (page) => {
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    return page.getByRole("listbox", { name: "Suggestions" });
  },
  "display-menu": async (page) => {
    await page.getByRole("button", { name: "Display", exact: true }).click();
    return page.getByRole("dialog", { name: "Display options" });
  },
  "new-project": async (page) => {
    // The web names a new project in place, in the rail.
    await page.getByRole("button", { name: "New project", exact: true }).click();
    return page.getByRole("textbox", { name: "Project name" });
  },
  templates: async (page) => {
    await page.getByRole("button", { name: "Sidebar options" }).click();
    await page.getByRole("menuitem", { name: "Templates" }).click();
    // The closing menu hands focus back to its trigger (a moment later), whose tooltip then
    // shows: let it land, then take it away.
    await page.waitForTimeout(200);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    return page.getByRole("heading", { name: "Templates" });
  },
  "import-tasks": async (page) => {
    await page.getByRole("button", { name: "Sidebar options" }).click();
    await page.getByRole("menuitem", { name: "Import tasks…" }).click();
    return page.getByRole("dialog", { name: "Import tasks" });
  },
  "time-report": async (page) => {
    // A project's report: its panel (the detail pane's Project view) holds the button.
    await page.getByRole("button", { name: /^Panel view: / }).click();
    await page.getByRole("menuitemradio", { name: /Project/ }).click();
    await page.getByRole("button", { name: "Time report" }).click();
    return page.getByRole("dialog", { name: "Time report" });
  },
  "full-page": async (page, step) => {
    await row(page, step.task!)
      .getByRole("button", { name: titleOf(step.task!), exact: true })
      .click();
    await page.getByRole("button", { name: "Open full page" }).first().click();
    return page.getByRole("button", { name: /back|close/i }).first();
  },
  "quick-add": async (page) => {
    // The bottom bar's + (Create new, ⌥N); the Inbox's triage bar stands in its
    // place while a triage task is selected, so its shortcut opens it then.
    const plus = page.getByRole("button", { name: /^Create new/ });
    if (await plus.isVisible()) await plus.click();
    else await page.keyboard.press("Alt+KeyN");
    return page.getByRole("dialog");
  },
};

function titleOf(handle: string): string {
  const task = PARITY_FIXTURE.tasks.find((t) => t.handle === handle);
  if (!task) throw new Error(`The parity seed has no task ${handle}.`);
  return task.title;
}

async function openSurface(page: Page, step: Step): Promise<void> {
  const open = SURFACES[step.surface!];
  if (!open) throw new Error(`The web player has no surface "${step.surface}".`);
  const shown = await open(page, step);
  await expect(shown.first()).toBeVisible({ timeout: 10_000 });
}

function target(page: Page, name: string): Locator {
  return page.getByRole("button", { name }).first();
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

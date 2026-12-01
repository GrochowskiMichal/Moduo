import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { type Browser, expect, type Page, test } from "@playwright/test";

import { rest, signInPage, stackKeys } from "../tests/support/local-stack";
import { auditInPage, FAINT_RATIO, type Finding, INVISIBLE_RATIO, SURFACE_AREA } from "./audit";
import { removeThemesWorkspace, seedThemesWorkspace, type ThemesWorkspace } from "./seed";

/**
 * AC14 (specs/themes.md, TH-7): every anchor page — Home, Tasks, Notes,
 * Calendar, Email, Contacts, Chat, Settings — on Black, Dark and Light, at
 * Standard and High contrast, with real content (e2e/themes/seed.ts, the
 * local stack). Each page is saved to .themes/<surface>-<contrast>/<page>.png
 * for review against .design/themes/prototypes/round-2.html, and audited in
 * the page (e2e/themes/audit.ts): no text under 3:1 against what it sits on,
 * no near-white surface on a dark look or near-black one on Light.
 *
 *   scripts/agent/e2e.sh --project=themes
 *   bun scripts/themes/contact-sheet.ts     # the pages × looks grid from .themes/
 *
 * The pictures are for a human; nothing here compares pixels with a baseline.
 * Email runs on the fixture mail engine (`moduo:mail:engine` = "fixture"), the
 * real Mail UI over generated mail, since the web build has no engine.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const THEMES_OUT = path.join(ROOT, ".themes");

const SURFACES = ["black", "dark", "light"] as const;
const CONTRASTS = ["standard", "high"] as const;

type AnchorPage = {
  id: string;
  path: (seed: ThemesWorkspace) => string;
  /** Something only the seeded content draws, so the shot waits for real data. */
  ready: (page: Page) => ReturnType<Page["getByText"]>;
};

const PAGES: AnchorPage[] = [
  { id: "home", path: () => "/", ready: (p) => p.getByText("Hero section layout").first() },
  {
    id: "tasks",
    path: (s) => `/tasks?place=${s.project}&id=${s.task}`,
    ready: (p) => p.getByText("Pricing page copy").first(),
  },
  {
    id: "notes",
    path: (s) => `/notes?id=${s.note}`,
    ready: (p) => p.getByText("Open question", { exact: false }).first(),
  },
  // Today's standup: the week view opens on today, whatever the weekday.
  { id: "calendar", path: () => "/calendar", ready: (p) => p.getByText("Standup").first() },
  {
    id: "email",
    path: () => "/email",
    ready: (p) => p.getByRole("button", { name: /^Inbox\s*,/ }).first(),
  },
  {
    id: "contacts",
    path: (s) => `/contacts?type=contact&id=${s.contact}`,
    ready: (p) => p.getByText("Head of Marketing").first(),
  },
  {
    id: "chat",
    path: (s) => `/chat?c=${s.general}`,
    ready: (p) => p.getByText("Both versions are up", { exact: false }).first(),
  },
  {
    id: "settings",
    path: () => "/settings?section=appearance",
    ready: (p) => p.getByRole("dialog").getByText("Surface").first(),
  },
  // Two more sections than TH-5's Appearance PNGs: a people list with roles, and the plan cards.
  {
    id: "settings-access",
    path: () => "/settings?section=access",
    ready: (p) => p.getByRole("dialog").getByText("Mara Tint").first(),
  },
  {
    id: "settings-billing",
    path: () => "/settings?section=billing",
    ready: (p) => p.getByRole("dialog").first(),
  },
];

/**
 * Findings that are deliberate, each with its reason. Keyed by a substring of
 * the finding's text (or "surface:<fill>"), per page. Keep this short: a new
 * entry needs the same review as a token change.
 */
const ALLOWED: Record<string, Array<{ match: string; why: string }>> = {};

let seed: ThemesWorkspace | undefined;
type PageReport = {
  /** Text under 3:1 or a hard-coded surface: these fail the run. */
  failing: Finding[];
  /** Text between 3:1 and 4.5:1, measured, for a human to judge. */
  faint: Finding[];
  /** Requests the page made that the local stack refused (4xx/5xx), and columns the schema shim dropped. */
  refused: string[];
};
const report: Record<string, Record<string, PageReport>> = {};

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  seed = await seedThemesWorkspace();
});

test.afterAll(async () => {
  mkdirSync(THEMES_OUT, { recursive: true });
  writeFileSync(path.join(THEMES_OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await removeThemesWorkspace(seed);
});

/** Store the look in the cloud copy too, newer than any earlier run's, so a boot never pulls another look down. */
async function pinAppearance(userId: string, look: Record<string, unknown>): Promise<void> {
  await rest("service", "user_preferences?on_conflict=user_id", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: { user_id: userId, appearance: look, appearance_updated_at: new Date().toISOString() },
  });
}

async function openLook(
  browser: Browser,
  s: ThemesWorkspace,
  surface: (typeof SURFACES)[number],
  contrast: (typeof CONTRASTS)[number],
  dropped: Set<string>,
): Promise<Page> {
  const look = { surface, matchSystem: false, contrast, tint: "neutral", accent: "mono" };
  await pinAppearance(s.owner.user.id, look);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: surface === "light" ? "light" : "dark",
    reducedMotion: "reduce",
    locale: "en-US",
  });
  const page = await context.newPage();
  await shimLocalSchema(page, dropped);
  await signInPage(page, s.owner, s.ws);
  await page.addInitScript(
    ({ userId, appearance }) => {
      window.localStorage.setItem(`moduo:consent:${userId}`, "denied");
      window.localStorage.setItem("moduo.appearance", JSON.stringify(appearance));
      window.localStorage.setItem("moduo.preferences", JSON.stringify({ motion: "reduced" }));
      window.localStorage.setItem("moduo:mail:engine", "fixture");
      window.localStorage.setItem("moduo:mail:fixture-messages", "300");
    },
    { userId: s.owner.user.id, appearance: look },
  );
  return page;
}

/**
 * The shared local stack can lag this branch's migrations (it is never reset
 * for one lane; AGENTS.md rule 13). A select naming a column the local table
 * doesn't have yet answers 400 and the page stays on its skeleton (Chat, after
 * the ANW columns on chat_messages). For the tables listed, drop such columns
 * from the request: the page draws what the local schema holds.
 */
const SHIMMED_TABLES = ["chat_messages"];

function localColumns(table: string): Set<string> {
  const run = spawnSync(
    "psql",
    [stackKeys().db, "-XAt", "-v", "ON_ERROR_STOP=1", "-v", `t=${table}`],
    {
      input:
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = :'t';\n",
      encoding: "utf8",
    },
  );
  if (run.status !== 0) throw new Error(`reading ${table}'s columns failed:\n${run.stderr}`);
  return new Set(run.stdout.split("\n").filter(Boolean));
}

async function shimLocalSchema(page: Page, dropped: Set<string>): Promise<void> {
  for (const table of SHIMMED_TABLES) {
    const have = localColumns(table);
    await page.route(`**/rest/v1/${table}?*`, (route) => {
      const url = new URL(route.request().url());
      const select = url.searchParams.get("select");
      if (!select || select === "*") return route.continue();
      const cols = select.split(",");
      const kept = cols.filter((c) => c.includes("(") || have.has(c.split(":")[0]!.trim()));
      for (const c of cols) if (!kept.includes(c)) dropped.add(`${table}.${c}`);
      url.searchParams.set("select", kept.join(","));
      return route.continue({ url: url.toString() });
    });
  }
}

async function settle(page: Page): Promise<void> {
  await page
    .waitForLoadState("networkidle", { timeout: 5_000 })
    .catch(() => undefined /* a live socket never idles; the checks below still hold */);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  await page.mouse.move(-10, -10);
  await page.waitForTimeout(400);
}

const allowed = (pageId: string, f: Finding) =>
  (ALLOWED[pageId] ?? []).some((a) =>
    f.kind === "text" ? f.text.includes(a.match) : a.match === `surface:${f.fill}`,
  );

// THEMES_ONLY=chat,email and THEMES_LOOKS=light-high narrow a run while fixing one page.
const ONLY = process.env.THEMES_ONLY?.split(",");
const LOOKS = process.env.THEMES_LOOKS?.split(",");

for (const surface of SURFACES) {
  for (const contrast of CONTRASTS) {
    const lookId = `${surface}-${contrast}`;
    if (LOOKS && !LOOKS.includes(lookId)) continue;
    test(`anchor pages on ${surface}, ${contrast} contrast`, async ({ browser }) => {
      test.setTimeout(240_000);
      const s = seed!;
      const dropped = new Set<string>();
      const page = await openLook(browser, s, surface, contrast, dropped);
      const dir = path.join(THEMES_OUT, lookId);
      mkdirSync(dir, { recursive: true });
      report[lookId] = {};
      let errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("response", (r) => {
        if (r.status() >= 400 && !r.url().includes("/__tsd/"))
          errors.push(`http ${r.status()}: ${r.url().slice(0, 200)}`);
      });
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(`console: ${m.text().slice(0, 300)}`);
      });
      for (const anchor of PAGES.filter((p) => !ONLY || ONLY.includes(p.id))) {
        rmSync(path.join(dir, `${anchor.id}.failed.png`), { force: true });
        errors = [];
        dropped.clear();
        await page.goto(anchor.path(s));
        try {
          await expect(anchor.ready(page)).toBeVisible({ timeout: 30_000 });
        } catch (error) {
          // What the page drew instead, to see why the content never came.
          await page.screenshot({ path: path.join(dir, `${anchor.id}.failed.png`) });
          console.log(`${anchor.id} never drew its content; page errors:\n${errors.join("\n")}`);
          throw error;
        }
        await expect(page.locator("html")).toHaveAttribute("data-surface", surface);
        await expect(page.locator("html")).toHaveAttribute("data-contrast", contrast);
        await settle(page);
        await page.screenshot({
          path: path.join(dir, `${anchor.id}.png`),
          animations: "disabled",
          caret: "hide",
        });
        const findings = await page.evaluate(auditInPage, {
          mode: surface === "light" ? "light" : "dark",
          invisibleRatio: INVISIBLE_RATIO,
          faintRatio: FAINT_RATIO,
          surfaceArea: SURFACE_AREA,
        });
        const isFaint = (f: Finding) => f.kind === "text" && f.level === "faint";
        const failing = findings.filter((f) => !isFaint(f) && !allowed(anchor.id, f));
        report[lookId][anchor.id] = {
          failing,
          faint: findings.filter(isFaint),
          refused: [
            ...errors.filter((e) => e.startsWith("http")),
            ...[...dropped].map((c) => `shim dropped ${c}`),
          ],
        };
        expect.soft(failing, `${anchor.id} on ${lookId}`).toEqual([]);
      }
      await page.context().close();
    });
  }
}

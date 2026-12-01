import { defineConfig, devices } from "@playwright/test";

import { e2eAppUrl, e2ePort, runsProject } from "../scripts/agent/e2e-env";

const STORYBOOK_URL = process.env.STORYBOOK_URL ?? "http://127.0.0.1:6006";
// An e2e run against a dev server you started yourself (a worktree's own
// port, pointed at the local stack): set E2E_BASE_URL and no servers start.
const E2E_BASE_URL = process.env.E2E_BASE_URL;
// Without it the run starts this worktree's own dev server on a port derived
// from the worktree's path (scripts/agent/e2e-env.ts), never 8081, and never
// reuses a server it did not start: a run in worktree A must not test whatever
// B left on 8081. `bun run e2e` in the main checkout works the same way.
const APP_URL = E2E_BASE_URL ?? e2eAppUrl;

export default defineConfig({
  // The whole folder: tests/ and the feature folders (calendar/, contacts/,
  // spine/, tasks/, …), which a "./tests" testDir never ran. billing/ has its
  // own config (playwright.billing.config.ts).
  testDir: ".",
  timeout: 30_000,
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.01,
    },
  },
  use: {
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "e2e",
      testIgnore: [
        "**/visual/**",
        "**/perf/**",
        "**/clips/**",
        "billing/**",
        "smoke/**",
        "parity/**",
        "themes/**",
      ],
      // One spec at a time: every spec signs in as the same seed person in
      // the same workspace on the local stack, so parallel files read each
      // other's rows (a bell's newest notices, a project's order, the
      // offline queue's sync line). Serial, the whole suite passes together.
      workers: 1,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: APP_URL,
      },
    },
    {
      // The signed-out smoke CI runs (`bun run e2e:smoke`): no stack, no sign-in.
      name: "smoke",
      testDir: "./smoke",
      retries: process.env.CI ? 1 : 0,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: APP_URL,
      },
    },
    {
      // The 10,000-task budget (TV-D11b): `bun run perf`, on the local stack.
      name: "perf",
      testMatch: ["**/perf/**/*.spec.ts"],
      timeout: 120_000,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: APP_URL,
      },
    },
    // The web half of the native parity check (specs/native-visual-parity.md,
    // NV-2): every scene of parity/scenes.json, as the parity person on the
    // local stack (`bun run parity:seed`), saved to .parity/web/<scene>.png.
    // The window, clock and look come from scenes.json (parity/web.ts).
    {
      name: "parity",
      testMatch: ["parity/**/*.spec.ts"],
      timeout: 90_000,
      workers: 1,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: APP_URL,
        // A recipe step that finds nothing fails fast and leaves its page's tree.
        actionTimeout: 15_000,
      },
    },
    // The themes visual pass (specs/themes.md, TH-7, AC14): every anchor page
    // on Black, Dark and Light at both contrasts, from its own seeded
    // workspace on the local stack, saved to .themes/ and audited for
    // invisible text and hard-coded surfaces (e2e/themes/). A bare `bun run e2e`
    // runs it too (it writes only its own two people's rows); run it alone with
    // `scripts/agent/e2e.sh --project=themes`.
    {
      name: "themes",
      testMatch: ["themes/**/*.spec.ts"],
      timeout: 240_000,
      workers: 1,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: APP_URL,
      },
    },
    // Tasks' welcome clips (TV-U17): frames of the real app, written to
    // public/welcome. Only with MODUO_CLIPS=1, so a plain `playwright test`
    // (bun run e2e) never rewrites them; run by hand when the UI changes.
    ...(process.env.MODUO_CLIPS
      ? [
          {
            name: "clips",
            testMatch: ["**/clips/**/*.spec.ts"],
            timeout: 180_000,
            use: {
              ...devices["Desktop Chrome"],
              baseURL: APP_URL,
            },
          },
        ]
      : []),
    // A bare `bun run e2e` runs this too: a spec with no baseline fails and
    // writes one into visual/*-snapshots/. Delete those, never commit them unreviewed.
    {
      name: "visual",
      testMatch: ["**/visual/**/*.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: STORYBOOK_URL,
        viewport: { width: 1280, height: 720 },
        colorScheme: "dark",
      },
    },
  ],
  webServer: E2E_BASE_URL
    ? []
    : [
        // Playwright starts every entry whatever `--project` says, so each
        // server boots only when a project that needs it is part of the run.
        ...(["e2e", "smoke", "perf", "clips", "parity", "themes"].some((name) => runsProject(name))
          ? [
              {
                // Rsbuild directly (not `bun run dev:web`): that script pins
                // --port 8081 on the command line, which would beat the port here.
                command: `../../node_modules/.bin/rsbuild dev --host 127.0.0.1 --port ${e2ePort}`,
                cwd: "../apps/app",
                env: { MODUO_TARGET: "web" },
                url: APP_URL,
                reuseExistingServer: false,
                timeout: 120_000,
              },
            ]
          : []),
        ...(runsProject("visual")
          ? [
              {
                command: "bun run --cwd ../apps/storybook dev --no-open --ci",
                url: STORYBOOK_URL,
                reuseExistingServer: true,
                timeout: 180_000,
              },
            ]
          : []),
      ],
});

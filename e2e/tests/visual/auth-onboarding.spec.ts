import { expect, test } from "@playwright/test";

/**
 * Sign-in and onboarding — visual regression (specs/auth-onboarding.md AC1, AC2,
 * AC22). Each story is a frame of .design/auth-onboarding/prototypes/round-4.html
 * at 720 × 640; later blocks add their frames (C, I, O, K) here.
 * Local/manual + CI(visual project) only — NOT part of `bun run verify`.
 * Baselines are a deliberate human capture, compared against round 4 first:
 *   bun run storybook
 *   bunx playwright test --project=visual tests/visual/auth-onboarding.spec.ts --update-snapshots
 */

type Frame = {
  name: string;
  id: string;
  /** Appearance globals for the story (S9 is Light). */
  globals?: string;
  /** What the story's play function shows when it's done. */
  ready?: RegExp;
};

const PANEL = "components-auth-email-auth-panel";
const JOIN = "features-workspaces-join-steps";

// AO-2: S0–S9 (S6b–S6d come with AO-8).
const FRAMES: Frame[] = [
  { name: "S0-checking", id: `${PANEL}--s-0-checking` },
  { name: "S1-sign-in", id: `${PANEL}--s-1-sign-in` },
  { name: "S2-sending", id: `${PANEL}--s-2-sending`, ready: /Sending your code/ },
  { name: "S3-address-confirmed", id: `${PANEL}--s-3-address-confirmed` },
  { name: "S4-app-connecting", id: `${PANEL}--s-4-app-connecting` },
  { name: "notice-link-expired", id: `${PANEL}--notice-link-expired` },
  { name: "notice-signed-out", id: `${PANEL}--notice-signed-out` },
  { name: "notice-deleted", id: `${PANEL}--notice-deleted` },
  { name: "S5-not-on-the-list", id: `${PANEL}--s-5-not-on-the-list`, ready: /Join the waitlist/ },
  { name: "S6-on-the-list", id: `${PANEL}--s-6-on-the-list`, ready: /You're on the list/ },
  { name: "S7-too-many-codes", id: `${PANEL}--s-7-too-many-codes`, ready: /Try again in/ },
  { name: "S8-send-failed", id: `${PANEL}--s-8-send-failed`, ready: /^Try again$/ },
  { name: "S9-light", id: `${PANEL}--s-9-light`, globals: "theme:light" },
  // AO-3: C1–C6 (C1b is Safari's own bubble and C2's "Open Spark" needs the Mac app).
  { name: "C1-waiting", id: `${PANEL}--c-1-waiting-web`, ready: /Open Gmail/ },
  { name: "C2-new-code-link", id: `${PANEL}--c-2-new-code-link`, ready: /^Send a new code$/ },
  { name: "C3-checking", id: `${PANEL}--c-3-checking`, ready: /^Checking$/ },
  { name: "C4-wrong-code", id: `${PANEL}--c-4-wrong-code`, ready: /That code isn't right/ },
  { name: "C5-expired", id: `${PANEL}--c-5-expired`, ready: /This code has expired/ },
  { name: "C6-new-code-sent", id: `${PANEL}--c-6-new-code-sent`, ready: /We sent a new code/ },
  // AO-7: I1–I6.
  { name: "I1-signed-out", id: `${JOIN}--i-1-signed-out`, ready: /Join Northwind Studio/ },
  { name: "I1-invite-not-read", id: `${JOIN}--i-1-unread`, ready: /Join Moduo/ },
  { name: "I2-code", id: `${JOIN}--i-2-code`, ready: /Check your email/ },
  { name: "I3-join", id: `${JOIN}--i-3-join`, ready: /Join Northwind Studio\?/ },
  { name: "I4-another-address", id: `${JOIN}--i-4-other-address`, ready: /another address/ },
  { name: "I5-expired", id: `${JOIN}--i-5-expired`, ready: /has expired/ },
  { name: "I6-used", id: `${JOIN}--i-6-used`, ready: /has been used/ },
];

test.describe("auth and onboarding — visual snapshots", () => {
  test.use({ viewport: { width: 720, height: 640 } });

  for (const frame of FRAMES) {
    test(frame.name, async ({ page }) => {
      const globals = frame.globals ? `&globals=${frame.globals}` : "";
      await page.goto(`/iframe.html?id=${frame.id}&viewMode=story${globals}`);
      const root = page.locator("#storybook-root, #root").first();
      await root.waitFor({ state: "attached", timeout: 15_000 });
      if (frame.ready) await expect(page.getByText(frame.ready).first()).toBeVisible();
      await page.waitForTimeout(300);
      await expect(page).toHaveScreenshot(`${frame.name}.png`, {
        animations: "disabled",
        // S7's and the code step's countdowns tick and the wait mark moves: mask them.
        mask: [
          page.getByRole("button", { name: /Try again in/ }),
          page.getByText(/Send a new code in/),
          page.locator("canvas"),
        ],
      });
    });
  }
});

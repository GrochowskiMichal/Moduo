import { expect, type Page, test } from "@playwright/test";

import { type ChatRoom, makeChatRoom, removeChatRoom, seedHistory } from "./support/chat-room";
import { runTag, signInPage } from "./support/local-stack";

/**
 * Chat fixes A: what jsdom can't measure, measured in the real stream.
 * - A grouped line's hover time ends at the gutter's edge, never in the words.
 * - The stuck day label is a backed pill, clear of the top fade.
 * - The composer's placeholder starts at the caret and stops before the tools.
 * - The `@` menu, flipped above the composer, sits on the caret.
 */

test.describe.configure({ mode: "serial", timeout: 120_000 });

const OWNER = { email: "look-owner@moduo.local", password: "locallookowner", name: "Ola Look" };
const MEMBER = {
  email: "look-member@moduo.local",
  password: "locallookmember",
  name: "Priya Look",
};

let room: ChatRoom;
let tag: string;

test.beforeAll(async () => {
  tag = runTag();
  room = await makeChatRoom(OWNER, MEMBER, `Look ${tag}`);
  const DAY = 24 * 60;
  // Two days back and today, each a run of one person's lines (grouped rows).
  const rows = [2, 1, 0].flatMap((d) =>
    Array.from({ length: 18 }, (_, i) => ({
      author: d === 1 ? room.member : room.owner,
      body: `Line ${d}-${i} ${tag}`,
      minutesAgo: d * DAY + (18 - i) + 5,
    })),
  );
  await seedHistory(room, rows);
});

test.afterAll(async () => {
  await removeChatRoom(room);
});

async function open(page: Page) {
  await signInPage(page, room.owner, room.ws);
  await page.goto(`/chat?c=${room.general}`);
  const stream = page.getByTestId("message-stream");
  await expect(stream.getByText(`Line 0-17 ${tag}`)).toBeVisible({ timeout: 20_000 });
  return stream;
}

test("a grouped line's hover time ends before the words", async ({ page }) => {
  const stream = await open(page);
  const row = stream.locator("[data-message-id]", { hasText: `Line 0-16 ${tag}` });
  await row.hover();
  const time = row.locator('[data-slot="gutter-time"] time');
  await expect(time).toHaveCSS("opacity", "1");
  const timeBox = await time.boundingBox();
  const words = await row.getByText(`Line 0-16 ${tag}`).boundingBox();
  expect(timeBox && words).toBeTruthy();
  expect(timeBox!.x + timeBox!.width).toBeLessThanOrEqual(words!.x - 4);
  await expect(time).not.toHaveText(/AM|PM/);
});

test("the stuck day label is a backed pill, fully opaque under the fade", async ({ page }) => {
  const stream = await open(page);
  // Into yesterday's run: its day line has scrolled past and sticks.
  await stream
    .getByText(`Line 1-14 ${tag}`)
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  const pill = stream.locator('[data-stuck] [data-slot="day-separator"] [role="separator"] span');
  await expect(pill).toBeVisible({ timeout: 10_000 });
  const bg = await pill.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).not.toBe("rgba(0, 0, 0, 0)");
  const fade = await stream.evaluate(
    (el) =>
      Number.parseFloat(getComputedStyle(el).getPropertyValue("--stream-fade-top")) *
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
  );
  const top = (await stream.boundingBox())!.y;
  const box = (await pill.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(top + fade - 0.5);
  // Centred.
  const s = (await stream.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - (s.x + s.width / 2))).toBeLessThan(12);
});

test("the placeholder sits at the caret and stops before the tools", async ({ page }) => {
  await open(page);
  const box = page.locator("[data-composer-box]").first();
  const editable = box.locator('[contenteditable="true"]');
  const placeholder = box.getByText(/^Message /);
  const padLeft = await editable.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).paddingLeft),
  );
  const e = (await editable.boundingBox())!;
  const p = (await placeholder.boundingBox())!;
  const text = await placeholder.evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().x;
  });
  expect(Math.abs(text - (e.x + padLeft))).toBeLessThan(1);
  const tools = (await box.getByRole("button", { name: "Mention or link" }).boundingBox())!;
  expect(p.x + p.width).toBeLessThanOrEqual(tools.x);
});

test("the @ menu, flipped above the composer, sits on the caret", async ({ page }) => {
  await open(page);
  const editable = page.locator("[data-composer-box]").first().locator('[contenteditable="true"]');
  await editable.click();
  await page.keyboard.type("@Pri");
  const menu = page.getByRole("listbox", { name: "Mention" });
  await expect(menu).toBeVisible();
  const m = (await menu.boundingBox())!;
  const e = (await editable.boundingBox())!;
  // Its bottom edge is 8 px over the caret's line, not a full menu's height away.
  expect(m.y + m.height).toBeLessThanOrEqual(e.y + e.height);
  expect(e.y - (m.y + m.height)).toBeLessThan(24);
});

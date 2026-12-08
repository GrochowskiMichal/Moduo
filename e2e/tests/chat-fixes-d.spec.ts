import { expect, type Page, test } from "@playwright/test";

import { type ChatRoom, makeChatRoom, removeChatRoom, seedHistory } from "./support/chat-room";
import { runTag, signInPage } from "./support/local-stack";

/**
 * Chat fixes D: what jsdom can't measure, measured in the real stream.
 *   scripts/agent/e2e.sh tests/chat-fixes-d.spec.ts
 * - U9: the top message's toolbar sits inside its row, clear of the stuck
 *   day pill and the top fade (and the pointer reaches it).
 * - U11: a ⋯ menu stays one menu while you scroll, and once closed it never
 *   comes back when its row scrolls back in.
 * - CF-1: repeated spaces are kept; the row being edited has its own tint,
 *   apart from the hover fill; a bare www. address is a link.
 */

test.describe.configure({ mode: "serial", timeout: 120_000 });

const OWNER = { email: "fixd-owner@moduo.local", password: "localfixdowner", name: "Olga Fix" };
const MEMBER = { email: "fixd-member@moduo.local", password: "localfixdmember", name: "Piotr Fix" };

let room: ChatRoom;
let tag: string;

test.beforeAll(async () => {
  tag = runTag();
  room = await makeChatRoom(OWNER, MEMBER, `FixD ${tag}`);
  const rows = Array.from({ length: 40 }, (_, i) => ({
    author: i % 7 === 0 ? room.member : room.owner,
    body: `Line ${i} ${tag}`,
    minutesAgo: 60 - i,
  }));
  rows.push(
    { author: room.owner, body: `Gap a     b ${tag}`, minutesAgo: 8 },
    { author: room.owner, body: `Gap a b ${tag}`, minutesAgo: 7 },
    { author: room.owner, body: `See www.moduo.app ${tag}`, minutesAgo: 6 },
    { author: room.owner, body: `Last ${tag}`, minutesAgo: 5 },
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
  await expect(stream.getByText(`Last ${tag}`)).toBeVisible({ timeout: 20_000 });
  return stream;
}

const row = (page: Page, text: string) =>
  page.getByTestId("message-stream").locator("[data-message-id]", { hasText: text });

test("U9: the top message's toolbar sits inside its row, clear of the pill and the fade", async ({
  page,
}) => {
  const stream = await open(page);
  // A drawn message a way down, scrolled so its top sits just under the stream's top edge.
  // (Opened at the bottom, the stream can only scroll up: pick one above the top edge.)
  await stream.evaluate((feed) => {
    feed.scrollTop -= 400;
  });
  await page.waitForTimeout(400);
  const id = await stream.evaluate((feed) => {
    const top = feed.getBoundingClientRect().top;
    const above = [...feed.querySelectorAll<HTMLElement>("[data-message-id]")].filter(
      (m) => m.getBoundingClientRect().top - top < -10,
    );
    const el = above[above.length - 1]!;
    feed.scrollTop += el.getBoundingClientRect().top - top - 6;
    return el.dataset.messageId!;
  });
  await page.waitForTimeout(300);
  const target = stream.locator(`[data-message-id="${id}"]`);
  await page.waitForTimeout(300);
  await target.hover();
  const bar = target.getByRole("toolbar", { name: "Message actions" });
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("data-placement", "inside");
  const top = (await stream.boundingBox())!.y;
  const box = (await bar.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(top + 40);
  // The pointer reaches it: nothing (the pill, the fade) covers its middle.
  const hit = await page.evaluate(
    ({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[role="toolbar"]'),
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(hit).toBe(true);
  // A row lower down keeps the usual lift over its top edge.
  const lowId = await stream.evaluate((feed) => {
    const r = feed.getBoundingClientRect();
    const el = [...feed.querySelectorAll<HTMLElement>("[data-message-id]")].find((m) => {
      const t = m.getBoundingClientRect().top;
      return t - r.top > 200 && t < r.bottom - 60;
    })!;
    return el.dataset.messageId!;
  });
  const low = stream.locator(`[data-message-id="${lowId}"]`);
  await low.hover();
  await expect(low.getByRole("toolbar")).toHaveAttribute("data-placement", "above");
});

test("U11: an open ⋯ menu stays one menu while scrolling and doesn't come back once closed", async ({
  page,
}) => {
  const stream = await open(page);
  await row(page, `Last ${tag}`).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(1);
  await stream.evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.waitForTimeout(400);
  await stream.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(400);
  await expect(page.getByRole("menu")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await stream.evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.waitForTimeout(400);
  await stream.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(400);
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("CF-1: spaces kept, www. linked, the edited row tinted apart from hover", async ({ page }) => {
  await open(page);
  // By exact text (Playwright's text match folds the spaces this checks).
  const width = (text: string) =>
    page
      .getByTestId("message-stream")
      .locator('[data-slot="message-body"] p')
      .evaluateAll((ps, want) => {
        const p = ps.find((el) => el.textContent === want)!;
        const r = document.createRange();
        r.selectNodeContents(p);
        return r.getBoundingClientRect().width;
      }, text);
  expect(await width(`Gap a     b ${tag}`)).toBeGreaterThan((await width(`Gap a b ${tag}`)) + 10);

  await expect(
    row(page, `See www.moduo.app ${tag}`).getByRole("link", { name: "www.moduo.app" }),
  ).toHaveAttribute("href", "https://www.moduo.app");

  const hovered = row(page, `See www.moduo.app ${tag}`);
  await hovered.hover();
  await page.waitForTimeout(250);
  const hoverFill = await hovered.evaluate((el) => getComputedStyle(el).backgroundColor);
  // ↑ in the empty composer edits your last message.
  await page.locator('[data-chat-composer] [contenteditable="true"]').first().click();
  await page.keyboard.press("ArrowUp");
  const editing = page.locator("[data-message-id][data-editing]");
  await expect(editing).toHaveCount(1);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(250);
  const editFill = await editing.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(editFill).not.toBe("rgba(0, 0, 0, 0)");
  expect(editFill).not.toBe(hoverFill);
});

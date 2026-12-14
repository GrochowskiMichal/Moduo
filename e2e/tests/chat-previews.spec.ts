import { expect, type Page, test } from "@playwright/test";

import { type ChatRoom, makeChatRoom, removeChatRoom, sendAs } from "./support/chat-room";
import { runTag, signInPage } from "./support/local-stack";

/**
 * Chat CF-7 (call 13): link previews in the real stream.
 *   scripts/agent/e2e.sh tests/chat-previews.spec.ts
 * The `chat-link-preview` function isn't served by the shared stack (its
 * runtime serves the main checkout), so the spec answers it here with what
 * the function sends; its own tests cover the reading. The image path and the
 * players are answered here too: nothing leaves the machine.
 * - a compact card for a plain site; a rich card for Loom whose player loads
 *   only after a click;
 * - only the sender gets the ×; removing it is stored on the message, so the
 *   card stays gone after a reload, for the other person too;
 * - ⋯ → Remove preview does the same;
 * - a card landing at the bottom keeps the stream at the bottom.
 */

test.describe.configure({ mode: "serial", timeout: 120_000 });

const OWNER = { email: "cf7-owner@moduo.local", password: "localcf7owner", name: "Lena Preview" };
const MEMBER = { email: "cf7-member@moduo.local", password: "localcf7member", name: "Tom Preview" };
const LOOM_ID = "0123456789abcdef0123456789abcdef";
const IMAGE = "/storage/v1/object/sign/chat-link-previews/e2e?token=t";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

let room: ChatRoom;
let tag: string;
const sent: Record<string, string> = {};

test.beforeAll(async () => {
  tag = runTag();
  room = await makeChatRoom(OWNER, MEMBER, `Previews ${tag}`);
  sent.acme = await sendAs(
    room.owner,
    room.general,
    `Brand rules https://acmecorp.example/brand ${tag}`,
  );
  sent.loom = await sendAs(
    room.owner,
    room.general,
    `Walkthrough https://www.loom.com/share/${LOOM_ID} ${tag}`,
  );
  sent.theirs = await sendAs(room.member, room.general, `Theirs https://other.example/page ${tag}`);
  sent.menu = await sendAs(room.owner, room.general, `Menu https://menu.example/x ${tag}`);
  sent.last = await sendAs(room.owner, room.general, `Last https://last.example/end ${tag}`);
});

test.afterAll(async () => {
  await removeChatRoom(room);
});

function previewFor(url: string) {
  if (/(^|\.)loom\.com$/.test(new URL(url).hostname)) {
    return {
      url,
      site: "Loom",
      title: "New nav walkthrough",
      provider: "loom",
      embed: `https://www.loom.com/embed/${LOOM_ID}?autoplay=1`,
      duration: 161,
      image: IMAGE,
    };
  }
  const host = new URL(url).hostname;
  return {
    url,
    site: host,
    title: `Page on ${host}`,
    description: "A page for the spec.",
    image: IMAGE,
  };
}

async function answerPreviews(page: Page) {
  const asked: string[] = [];
  await page.route("**/functions/v1/chat-link-preview", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204 });
    const { items } = route.request().postDataJSON() as {
      items: Array<{ message_id: string; url: string }>;
    };
    asked.push(...items.map((i) => i.message_id));
    const previews = Object.fromEntries(items.map((i) => [i.message_id, previewFor(i.url)]));
    await route.fulfill({ json: { previews } });
  });
  await page.route("**/storage/v1/object/sign/chat-link-previews/**", (route) =>
    route.fulfill({ body: PNG, contentType: "image/png" }),
  );
  await page.route("https://www.loom.com/**", (route) =>
    route.fulfill({ body: "<html><body>player</body></html>", contentType: "text/html" }),
  );
  return asked;
}

async function open(page: Page, who: ChatRoom["owner"]) {
  const asked = await answerPreviews(page);
  await signInPage(page, who, room.ws);
  await page.goto(`/chat?c=${room.general}`);
  const stream = page.getByTestId("message-stream");
  await expect(stream.getByText(`Last https://last.example/end ${tag}`)).toBeVisible({
    timeout: 20_000,
  });
  return { stream, asked };
}

const row = (page: Page, id: string) =>
  page.getByTestId("message-stream").locator(`[data-message-id="${id}"]`);
const card = (page: Page, id: string) => row(page, id).locator('[data-slot="link-preview"]');

test("cards: compact for a plain site, rich for Loom with its player loaded only on click", async ({
  page,
}) => {
  await open(page, room.owner);
  const acme = card(page, sent.acme!);
  await expect(acme).toBeVisible();
  await expect(acme).toHaveAttribute("data-shape", "compact");
  const link = acme.getByRole("link", { name: "Page on acmecorp.example" });
  await expect(link).toHaveAttribute("href", "https://acmecorp.example/brand");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(acme.locator("img")).toHaveAttribute("referrerpolicy", "no-referrer");

  const loom = card(page, sent.loom!);
  await expect(loom).toHaveAttribute("data-shape", "rich");
  await expect(loom.getByText("2:41")).toBeVisible();
  await expect(loom.locator("iframe")).toHaveCount(0);
  await loom.getByRole("button", { name: "Play New nav walkthrough" }).click();
  await expect(loom.locator("iframe")).toHaveAttribute(
    "src",
    `https://www.loom.com/embed/${LOOM_ID}?autoplay=1`,
  );
});

test("a card landing at the bottom keeps the stream at the bottom", async ({ page }) => {
  const { stream } = await open(page, room.owner);
  await expect(card(page, sent.last!)).toBeVisible();
  await page.waitForTimeout(300);
  const gap = await stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  expect(gap).toBeLessThan(24);
});

test("only the sender gets the ×; removing is stored, so the card stays gone for everyone", async ({
  browser,
}) => {
  const ownerPage = await browser.newPage();
  await open(ownerPage, room.owner);
  await expect(card(ownerPage, sent.theirs!)).toBeVisible();
  await expect(
    card(ownerPage, sent.theirs!).getByRole("button", { name: "Remove preview" }),
  ).toHaveCount(0);

  const acme = card(ownerPage, sent.acme!);
  await row(ownerPage, sent.acme!).hover();
  await acme.getByRole("button", { name: "Remove preview" }).click();
  await expect(card(ownerPage, sent.acme!)).toHaveCount(0);

  await ownerPage.reload();
  await expect(
    ownerPage.getByTestId("message-stream").getByText(`Last https://last.example/end ${tag}`),
  ).toBeVisible({
    timeout: 20_000,
  });
  await expect(card(ownerPage, sent.loom!)).toBeVisible();
  await expect(card(ownerPage, sent.acme!)).toHaveCount(0);
  await ownerPage.close();

  const memberPage = await browser.newPage();
  const { asked } = await open(memberPage, room.member);
  await expect(card(memberPage, sent.loom!)).toBeVisible();
  await expect(card(memberPage, sent.acme!)).toHaveCount(0);
  expect(asked).not.toContain(sent.acme);
  await memberPage.close();
});

test("⋯ → Remove preview on your own message", async ({ page }) => {
  await open(page, room.owner);
  await expect(card(page, sent.menu!)).toBeVisible();
  // On the words, not the card (a link keeps the browser's own menu).
  const words = (id: string) => row(page, id).locator('[data-slot="message-body"]');
  await words(sent.menu!).click({ button: "right", position: { x: 4, y: 6 } });
  await page.getByRole("menuitem", { name: "Remove preview" }).click();
  await expect(card(page, sent.menu!)).toHaveCount(0);
  // Someone else's message has no such item.
  await page.keyboard.press("Escape");
  await words(sent.theirs!).click({ button: "right", position: { x: 4, y: 6 } });
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Remove preview" })).toHaveCount(0);
});

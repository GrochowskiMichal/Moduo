import { expect, type Page, test } from "@playwright/test";

import { type ChatRoom, makeChatRoom, removeChatRoom } from "./support/chat-room";
import { rest, runTag, signInPage } from "./support/local-stack";

/**
 * CF-8 (call 14): Send later, end to end on the local stack.
 *   scripts/agent/e2e.sh tests/chat-schedule.spec.ts
 * The Send button's chevron schedules the message for Tomorrow 9:00; the box
 * empties; the message shows at the end of the conversation as yours, grey,
 * "Sends tomorrow …"; the other member doesn't read it (on the server); its ⋯
 * → Cancel takes it away, on the server too.
 */

test.describe.configure({ mode: "serial", timeout: 120_000 });

const OWNER = { email: "sched-owner@moduo.local", password: "localschedowner", name: "Olga Sched" };
const MEMBER = {
  email: "sched-member@moduo.local",
  password: "localschedmember",
  name: "Piotr Sched",
};

let room: ChatRoom;
let tag: string;

test.beforeAll(async () => {
  tag = runTag();
  room = await makeChatRoom(OWNER, MEMBER, `Sched ${tag}`);
});

test.afterAll(async () => {
  if (room) {
    // Nothing of this run waits for the minute job.
    await rest("service", `chat_scheduled_messages?workspace_id=eq.${room.ws}`, {
      method: "DELETE",
    });
  }
  await removeChatRoom(room);
});

const composer = (page: Page) => page.locator('[data-chat-composer] [contenteditable="true"]');
const scheduledRow = (page: Page, text: string) =>
  page.locator("[data-scheduled-id]", { hasText: text });

type Row = { id: string; body: string; send_at: string; author_id: string };

test("Send later → Tomorrow puts a grey row at the end; only you see it; Cancel takes it away", async ({
  page,
}) => {
  await signInPage(page, room.owner, room.ws);
  await page.goto(`/chat?c=${room.general}`);
  await expect(composer(page)).toBeVisible({ timeout: 20_000 });

  // Empty: the chevron is off.
  const chevron = page.locator('[data-chat-composer] [data-slot="send-later"]');
  await expect(chevron).toBeDisabled();

  const body = `Morning, the review moved to 10:00 ${tag}`;
  await composer(page).click();
  await page.keyboard.type(body);
  await expect(chevron).toBeEnabled();
  await chevron.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Send later")).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Pick a date and time/ })).toBeVisible();
  await menu.getByRole("menuitem", { name: /Tomorrow/ }).click();

  // The box empties; the row is at the end of the stream, grey, with its time.
  await expect(composer(page)).toHaveText("");
  const row = scheduledRow(page, body);
  await expect(row).toBeVisible();
  await expect(row.locator('[data-slot="scheduled-label"]')).toContainText(/^Sends tomorrow /);
  await expect(row.locator('[data-slot="scheduled-label"]')).not.toContainText("·");
  await expect(
    page.getByTestId("message-stream").locator("[data-message-id]", { hasText: body }),
  ).toHaveCount(0);

  // On the server: yours, for tomorrow 9:00 your time; the other member reads nothing.
  const mine = await rest<Row[]>(
    room.owner,
    `chat_scheduled_messages?channel_id=eq.${room.general}&select=id,body,send_at,author_id`,
  );
  expect(mine.map((r) => r.body)).toEqual([body]);
  expect(Date.parse(mine[0]!.send_at)).toBeGreaterThan(Date.now());
  const theirs = await rest<Row[]>(
    room.member,
    `chat_scheduled_messages?channel_id=eq.${room.general}&select=id`,
  );
  expect(theirs).toEqual([]);

  // It stays through a reload (read from the server, not the device copy).
  await page.reload();
  await expect(scheduledRow(page, body)).toBeVisible({ timeout: 20_000 });

  // ⋯ → Cancel.
  await scheduledRow(page, body).hover();
  await scheduledRow(page, body).getByRole("button", { name: "Scheduled message options" }).click();
  const options = page.getByRole("menu");
  await expect(options.getByRole("menuitem")).toHaveText(["Send now", "Edit", "Cancel"]);
  await options.getByRole("menuitem", { name: "Cancel" }).click();
  await expect(scheduledRow(page, body)).toHaveCount(0);
  const after = await rest<Row[]>(
    room.owner,
    `chat_scheduled_messages?channel_id=eq.${room.general}&select=id`,
  );
  expect(after).toEqual([]);
});

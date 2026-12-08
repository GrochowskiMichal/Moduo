import { expect, type Page, test } from "@playwright/test";

import { type ChatRoom, makeChatRoom, removeChatRoom, sendAs } from "./support/chat-room";
import { rest, rpc, runTag, signInPage } from "./support/local-stack";

/**
 * Chat v2 CV-8b · the right panel and the dialogs on the real app (AC15.5,
 * AC8.7's frames, AC11.4's people with state, AC10.9), against the local stack:
 *   scripts/agent/e2e.sh tests/chat-details.spec.ts
 * A Duo room of its own (details-owner@ and details-member@moduo.local). New
 * channel asks only for a name (call 11); its topic and people are set from
 * Details. Details lists its people (you first, with presence), Pinned and
 * Decisions (empty, then one marked from ⋯, CV-14); Channel settings… holds a
 * quiet history of every logged change (call 8); a pin opens in context and a
 * person opens their card; a row's Mark read clears it (call 12); Browse
 * channels joins a public channel; ⌘N is New message, where only yourself
 * offers a note; a viewer can't start one.
 */

test.describe.configure({ mode: "serial", timeout: 120_000 });

const OWNER = {
  email: "details-owner@moduo.local",
  password: "localdetailsowner",
  name: "Ola Nowak",
};
const MEMBER = {
  email: "details-member@moduo.local",
  password: "localdetailsmember",
  name: "Piotr Wis",
};

let room: ChatRoom;
let tag: string;
let channelId = "";

test.beforeAll(async () => {
  tag = runTag();
  room = await makeChatRoom(OWNER, MEMBER, `Details ${tag}`);
});

test.afterAll(async () => {
  await removeChatRoom(room);
});

const nav = (page: Page) => page.getByRole("navigation", { name: "Conversations" });
const details = (page: Page) => page.locator('[data-slot="chat-details"]');
const panel = (page: Page) => page.locator('[data-panel-module="chat"]');

test("Details: history, decisions, chains, people", async ({ page }) => {
  await signInPage(page, room.owner, room.ws);
  await page.goto("/chat");
  await expect(page).toHaveURL(new RegExp(`c=${room.general}`), { timeout: 20_000 });

  // New conversation from the left panel → New channel: a name and Private only (call 11).
  await nav(page).getByRole("button", { name: "New conversation" }).click();
  await page.getByRole("menuitem", { name: "New channel" }).click();
  const dialog = page.getByRole("dialog", { name: "New channel" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(1);
  await dialog.getByLabel("Name").fill(`Launch ${tag}`);
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-slot="conversation-toolbar"] h1')).toHaveText(`Launch ${tag}`, {
    timeout: 20_000,
  });
  channelId = new URL(page.url()).searchParams.get("c") ?? "";
  expect(channelId).toBeTruthy();

  // The topic and the people are set in Details afterwards: Channel settings… (call 8)
  // holds the topic, People's + adds Piotr.
  await details(page).getByRole("button", { name: "Channel settings…" }).click();
  const settings = page.getByRole("dialog", { name: "Channel settings" });
  await settings.getByLabel("Topic").fill("Homepage and brand guidelines");
  await settings.getByRole("button", { name: "Done" }).click();
  await expect(settings).toHaveCount(0);
  await details(page).getByRole("button", { name: "Add people" }).click();
  const add = page.getByRole("dialog", { name: `Add people to Launch ${tag}` });
  await add.getByLabel("People").fill("Piotr");
  await add.getByLabel("People").press("Enter");
  await expect(add.getByText(MEMBER.name)).toBeVisible();
  await add.getByRole("button", { name: "Add" }).click();
  await expect(add).toHaveCount(0);

  // Details is the panel's first view: About, Linked to, People (you first).
  // With Reply chains beside it (CV-12) the title is the view switcher, "Details ▾".
  await expect(panel(page).getByRole("button", { name: "Panel view: Details" })).toBeVisible();
  await expect(details(page).getByText("Homepage and brand guidelines")).toBeVisible({
    timeout: 15_000,
  });
  const people = details(page).locator('[data-slot="details-people"] button[data-person]');
  await expect(people).toHaveCount(2, { timeout: 15_000 });
  await expect(people.first()).toContainText(OWNER.name);
  await expect(people.first()).toContainText("you");
  await expect(people.nth(1)).toContainText(MEMBER.name);
  await expect(people.first().locator('[data-slot="presence"]')).toBeVisible();
  // The toolbar counts the people Details read.
  await expect(page.locator('[data-slot="conversation-toolbar"]')).toContainText("2 people");

  // Decisions: an empty frame until something is marked. Reply chains and the
  // manager's switches aren't in Details any more (call 8).
  await expect(details(page).locator('[data-slot="details-decisions"]')).toHaveText(
    "Nothing marked as a decision yet.",
  );
  await expect(details(page).locator('[data-slot="details-chains"]')).toHaveCount(0);
  await expect(details(page).getByText("Only managers can post")).toHaveCount(0);

  // A pin and an edit land in Pinned and in the history (AC15.5).
  const id = await sendAs(room.member, channelId, `staging is up ${tag}`);
  await rpc(room.member, "chat_op_pin", { p_message_id: id, p_pinned: true });
  await expect(page.getByRole("article").filter({ hasText: `staging is up ${tag}` })).toBeVisible({
    timeout: 15_000,
  });
  const pinned = details(page).locator('[data-slot="details-pinned"] button');
  await expect(pinned).toHaveCount(1, { timeout: 15_000 });
  await expect(pinned).toContainText(`staging is up ${tag}`);

  // ⋯ → Mark as decision (CV-14, AC8.7): the quiet label, Details' Decisions, the history.
  const decided = page.getByRole("article").filter({ hasText: `staging is up ${tag}` });
  await decided.hover();
  await decided.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /Mark as decision/ }).click();
  await expect(decided.locator('[data-slot="message-decision"]')).toHaveText("Decision", {
    timeout: 15_000,
  });
  const decisionRows = details(page).locator('[data-slot="details-decisions"] button');
  await expect(decisionRows).toHaveCount(1, { timeout: 15_000 });
  await expect(decisionRows).toContainText(`staging is up ${tag}`);

  // The history of every change is in Channel settings now (call 8).
  await expect(details(page).locator('[data-slot="details-history"]')).toHaveCount(0);
  await details(page).getByRole("button", { name: "Channel settings…" }).click();
  const history = page
    .getByRole("dialog", { name: "Channel settings" })
    .locator('[data-slot="details-history"]');
  await expect(history.locator('[data-op="chat.channel_create"]')).toContainText(
    "You created a channel",
  );
  await expect(history.locator('[data-op="chat.pin"]')).toContainText(
    `${MEMBER.name} pinned a message`,
  );
  await expect(history.locator('[data-op="chat.decision"]')).toContainText("You marked a decision");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Channel settings" })).toHaveCount(0);

  // A pin opens in context: an item with "← Details" and "Open in conversation".
  await pinned.click();
  await expect(
    panel(page).getByRole("heading", { name: `Message from ${MEMBER.name}` }),
  ).toBeVisible();
  await expect(
    panel(page).locator('[data-slot="message-in-context"] [data-current]'),
  ).toContainText(`staging is up ${tag}`);
  await expect(panel(page).getByRole("button", { name: "Open in conversation" })).toBeVisible();
  await panel(page).getByRole("button", { name: "Back to Details" }).click();

  // A person opens their card, with Message.
  await people.nth(1).click();
  const card = panel(page).locator('[data-slot="person-card"]');
  await expect(card).toContainText(MEMBER.name);
  await card.getByRole("button", { name: "Message" }).click();
  await expect(page.locator('[data-slot="conversation-toolbar"] h1')).toHaveText(MEMBER.name, {
    timeout: 20_000,
  });

  // Call 12: a row's hover action marks a conversation read without opening it.
  await sendAs(room.member, channelId, `one more thing ${tag}`);
  const launch = nav(page).locator(`[data-conversation="${channelId}"]`);
  await expect(launch).toHaveAttribute("data-unread", "true", { timeout: 15_000 });
  await launch.hover();
  await launch.locator("..").getByRole("button", { name: "Mark read" }).click();
  await expect(launch).not.toHaveAttribute("data-unread", "true", { timeout: 15_000 });
});

test("Browse channels joins a public channel", async ({ page }) => {
  const made = await rpc<{ id: string } | Array<{ id: string }>>(
    room.member,
    "chat_op_create_channel",
    {
      p_workspace_id: room.ws,
      p_name: `Reading ${tag}`,
      p_topic: "Books we're reading",
      p_is_private: false,
      p_member_ids: [],
      p_announcement: false,
    },
  );
  const reading = (Array.isArray(made) ? made[0] : made)?.id;
  expect(reading).toBeTruthy();
  await signInPage(page, room.owner, room.ws);
  await page.goto(`/chat?c=${room.general}`);
  // Browse channels is a quiet row under Channels (call 12).
  await nav(page).getByRole("button", { name: "Browse channels" }).click({ timeout: 20_000 });
  const browse = page.locator('[data-slot="browse-channels"]');
  await expect(browse.getByRole("heading", { name: "Browse channels" })).toBeVisible({
    timeout: 20_000,
  });
  const row = browse.locator(`[data-browse-channel="${reading}"]`);
  await expect(row).toContainText("Books we're reading, 1 person");
  await row.getByRole("button", { name: `Join Reading ${tag}` }).click();
  await expect(page).toHaveURL(new RegExp(`c=${reading}`), { timeout: 15_000 });
  await expect(page.locator('[data-chat-composer] [contenteditable="true"]')).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    nav(page).getByRole("button", { name: new RegExp(`^Reading ${tag}`) }),
  ).toBeVisible();
});

test("a direct message with only yourself offers a note; a viewer can't start one (AC10.9)", async ({
  page,
}) => {
  await signInPage(page, room.owner, room.ws);
  await page.goto(`/chat?c=${room.general}`);
  await expect(page.locator('[data-slot="conversation-toolbar"] h1')).toHaveText("General", {
    timeout: 20_000,
  });
  // ⌘N in Chat is New message (call 27): a person search (call 11).
  await page.locator('[data-slot="conversation-toolbar"]').click();
  await page.keyboard.press("ControlOrMeta+n");
  const dialog = page.getByRole("dialog", { name: "New message" });
  const to = dialog.getByLabel("To");
  await to.fill("Ola");
  await to.press("Enter");
  await expect(dialog.locator('[data-slot="dm-self"]')).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Capture a note" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // New message picks people and lands in the direct message.
  await nav(page).getByRole("button", { name: "New conversation" }).click();
  await page.getByRole("menuitem", { name: "New message" }).click();
  await to.fill("Piotr");
  await to.press("Enter");
  await to.press("Enter");
  await expect(page.locator('[data-slot="conversation-toolbar"] h1')).toHaveText(MEMBER.name, {
    timeout: 20_000,
  });

  await rest(
    "service",
    `workspace_members?workspace_id=eq.${room.ws}&user_id=eq.${room.member.user.id}`,
    { method: "PATCH", body: { role: "viewer" } },
  );
  try {
    await signInPage(page, room.member, room.ws);
    await page.goto(`/chat?c=${room.general}`);
    await expect(details(page)).toBeVisible({ timeout: 20_000 });
    await expect(nav(page).getByRole("button", { name: "New conversation" })).toHaveCount(0);
    await details(page)
      .locator('[data-slot="details-people"] button[data-person]')
      .filter({ hasText: OWNER.name })
      .click();
    await expect(panel(page).locator('[data-slot="person-card"]')).toContainText(OWNER.name);
    await expect(panel(page).getByRole("button", { name: "Message" })).toHaveCount(0);
  } finally {
    await rest(
      "service",
      `workspace_members?workspace_id=eq.${room.ws}&user_id=eq.${room.member.user.id}`,
      { method: "PATCH", body: { role: "member" } },
    );
  }
});

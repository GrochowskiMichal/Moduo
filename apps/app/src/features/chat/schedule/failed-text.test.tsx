// CF-8 review: a scheduled message that couldn't go, in a conversation you
// can't open any more, keeps its words reachable from Catch up's line.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { ChatRuntime, ChatScheduledMessage } from "../model";
import { FailedScheduledText, scheduledText } from "./failed-text";

afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const row = (id: string, body: string, failedAt: string | null): ChatScheduledMessage => ({
  id,
  workspaceId: "w",
  channelId: C,
  authorId: "me",
  replyToId: null,
  body,
  sendAt: "2026-12-09T09:00:00Z",
  failedAt,
  failedReason: failedAt ? "You're not a member of this conversation." : null,
  createdAt: "2026-12-08T09:00:00Z",
  updatedAt: "2026-12-08T09:00:00Z",
});

describe("a failed scheduled message's words in Catch up", () => {
  it("shows the failed one's words, one line, expandable, with Copy", async () => {
    const chat = {
      scheduled: async () => ({
        data: [
          row("a", "**Budget** for Monday\nsecond line", "2026-12-09T09:00:05Z"),
          row("b", "still waiting", null),
        ],
        error: null,
      }),
    } as unknown as ChatRuntime;
    render(<FailedScheduledText chat={chat} channelId={C} />);
    const words = await screen.findByRole("button", { name: /Budget for Monday/ });
    expect(screen.queryByText("still waiting")).toBeNull();
    expect(words.className).toContain("truncate");
    fireEvent.click(words);
    expect(words.getAttribute("aria-expanded")).toBe("true");
    expect(words.className).toContain("whitespace-pre-wrap");
    expect(screen.getByRole("button", { name: "Copy the message" })).toBeTruthy();
  });

  it("reads the stored form as plain words", () => {
    expect(scheduledText({ body: "**hi** there" })).toBe("hi there");
  });
});

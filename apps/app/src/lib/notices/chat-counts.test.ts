// Chat's counts outside Chat read through the runtime (`getRuntime().chat`),
// as the rest of the app does, never a Supabase client of their own.

import { describe, expect, it, rs } from "@rstest/core";

const fake = rs.hoisted(() => {
  const asked: string[][] = [];
  let batchFails = false;
  const chat = {
    catchupCounts: async (ids: readonly string[]) => {
      asked.push([...ids]);
      if (batchFails) throw new Error("no such function");
      return Object.fromEntries(ids.map((ws) => [ws, ws === "w1" ? 3 : 0]));
    },
    unreadCounts: async (ws: string) => [
      { channelId: "c1", unread: 1, mentions: 0, addressed: 1, catchup: ws === "w2" ? 2 : 0 },
      { channelId: "c2", unread: 0, mentions: 0, addressed: 0, catchup: ws === "w2" ? 1 : 0 },
    ],
  };
  return {
    asked,
    chat,
    failBatch: (on: boolean) => {
      batchFails = on;
    },
  };
});

rs.mock("../runtime", () => ({ getRuntime: () => ({ chat: fake.chat }) }));

import { readChatCounts, readWorkspaceChatCount } from "./chat-counts";

describe("chat counts through the runtime", () => {
  it("every workspace in one call", async () => {
    expect(await readChatCounts(["w1", "w2"])).toEqual({ w1: 3, w2: 0 });
    expect(fake.asked).toEqual([["w1", "w2"]]);
  });

  it("per workspace when the one call fails", async () => {
    fake.failBatch(true);
    expect(await readChatCounts(["w2"])).toEqual({ w2: 3 });
    fake.failBatch(false);
  });

  it("a workspace's count sums its conversations' open items", async () => {
    expect(await readWorkspaceChatCount("w2")).toBe(3);
  });
});

// The message-files read cache (one per runtime) forgets the last person's
// files when the signed-in person changes, as `sessionResources` does, and an
// answer asked for before then doesn't land.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

import { sessionResources } from "@/lib/resource-cache";

import type { ChatFile, ChatRuntime } from "../model";
import { prefetchMessageFiles, useMessageFiles } from "./read-cache";

afterEach(cleanup);

const M = "00000000-0000-4000-8000-0000000000f1";

function fakeChat(answer: () => Promise<{ data: ChatFile[]; error: null }>) {
  let asked = 0;
  const chat = {
    messageFiles: () => {
      asked += 1;
      return answer();
    },
  } as unknown as ChatRuntime;
  return { chat, asked: () => asked };
}

const file = {
  id: "f1",
  messageId: M,
  fileName: "notes.txt",
  mime: "text/plain",
  size: 10,
} as unknown as ChatFile;

describe("the message-files read cache", () => {
  it("a new person starts from an empty cache", async () => {
    const { chat, asked } = fakeChat(async () => ({ data: [file], error: null }));
    const first = renderHook(() => useMessageFiles(chat, M));
    await waitFor(() => expect(first.result.current).toHaveLength(1));
    first.unmount();
    // Signed out (or someone else signed in): the session's resources clear.
    sessionResources.clear();
    const second = renderHook(() => useMessageFiles(chat, M));
    expect(second.result.current).toBeNull();
    await waitFor(() => expect(asked()).toBe(2));
  });

  it("an answer asked for before the change doesn't land", async () => {
    let release: (v: { data: ChatFile[]; error: null }) => void = () => {};
    const { chat } = fakeChat(() => new Promise((r) => (release = r)));
    prefetchMessageFiles(chat, [M]);
    await new Promise((r) => setTimeout(r, 30));
    sessionResources.clear();
    release({ data: [file], error: null });
    await new Promise((r) => setTimeout(r, 0));
    const after = renderHook(() => useMessageFiles(chat, M));
    expect(after.result.current).toBeNull();
  });
});

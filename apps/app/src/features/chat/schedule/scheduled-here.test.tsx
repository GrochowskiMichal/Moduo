// CF-8: a failed scheduled message's Edit puts its text back in the composer
// and only then lets the row go. Where the conversation has no composer
// (archived, a viewer, announcements only) the row stays and its words are
// copied: the only copy of the text is never dropped.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

import type { ChatComposerHandle } from "../composer/chat-composer";
import type { ChatScheduledMessage } from "../model";
import type { ChatStore } from "../store/store";
import { useScheduledHere } from "./scheduled-here";

afterEach(cleanup);

const C = "00000000-0000-4000-8000-0000000000c1";
const failedRow: ChatScheduledMessage = {
  id: "00000000-0000-4000-8000-0000000000f1",
  workspaceId: "00000000-0000-4000-8000-0000000000a1",
  channelId: C,
  authorId: "00000000-0000-4000-8000-0000000000b1",
  replyToId: null,
  body: "The review moved to **10:00**",
  sendAt: "2026-12-08T08:00:00Z",
  failedAt: "2026-12-08T08:00:30Z",
  failedReason: "This channel is archived.",
  createdAt: "2026-12-07T08:00:00Z",
  updatedAt: "2026-12-08T08:00:30Z",
};

function setup(composer: ChatComposerHandle | null) {
  const scheduleCancel = rs.fn(async () => ({ data: true, error: null }));
  const store = {
    onLiveMessage: () => () => {},
    onDispose: () => () => {},
    draft: () => "",
    transport: {
      scheduled: async () => ({ data: [failedRow], error: null }),
      scheduleCancel,
    },
  } as unknown as ChatStore;
  const { result } = renderHook(() =>
    useScheduledHere({
      store,
      conversationId: C,
      streamRows: [],
      replyingTo: null,
      setReplyingTo: () => {},
      composerRef: { current: composer },
      streamRef: { current: null },
    }),
  );
  return { result, scheduleCancel };
}

describe("useScheduledHere · Edit on a failed row", () => {
  it("restores the text into the composer, then lets the row go", async () => {
    const restore = rs.fn(() => true);
    const { result, scheduleCancel } = setup({ focus() {}, insertText() {}, restore });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    act(() => result.current.edit(failedRow));
    expect(restore).toHaveBeenCalledWith(failedRow.body);
    await waitFor(() => expect(scheduleCancel).toHaveBeenCalledWith(failedRow.id));
  });

  it("with no composer here, keeps the row and copies its words", async () => {
    const writeText = rs.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { result, scheduleCancel } = setup(null);
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    act(() => result.current.edit(failedRow));
    expect(writeText).toHaveBeenCalledWith("The review moved to 10:00");
    expect(scheduleCancel).not.toHaveBeenCalled();
    expect(result.current.rows).toHaveLength(1);
  });
});

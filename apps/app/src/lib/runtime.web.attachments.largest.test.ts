// Chat-final call 26: Settings → Storage's largest files include Chat's files.
// `attachments_largest` (20261208130000) returns a chat row with its
// conversation and message and no task; the mapper places each row.

import { describe, expect, it, rs } from "@rstest/core";

rs.mock("./runtime.web.client", () => ({
  SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_URL: "",
  supabaseClient: {},
}));

const { mapLargestAttachmentRow } = await import("./runtime.web.attachments");

const base = {
  id: "f1",
  file_name: "deck.pdf",
  mime: "application/pdf",
  size_bytes: 4000,
  uploader_id: "u1",
  created_at: "2026-12-08T10:00:00Z",
};

describe("a largest-files row", () => {
  it("a task's file is placed on its task", () => {
    const row = mapLargestAttachmentRow({
      ...base,
      task_id: "t1",
      task_title: "Ship it",
      can_delete: true,
      entity_type: "task",
      channel_id: null,
      message_id: null,
      chain_id: null,
      conversation_name: null,
    });
    expect(row.place).toEqual({ type: "task", taskId: "t1", taskTitle: "Ship it" });
    expect(row.canDelete).toBe(true);
  });

  it("a chat file is placed on its conversation's message, with the conversation's name", () => {
    const row = mapLargestAttachmentRow({
      ...base,
      task_id: null,
      task_title: null,
      can_delete: false,
      entity_type: "chat_message",
      channel_id: "c1",
      message_id: "m1",
      chain_id: "m0",
      conversation_name: "Kestrel launch",
    });
    expect(row.place).toEqual({
      type: "chat",
      channelId: "c1",
      messageId: "m1",
      chainId: "m0",
      conversationName: "Kestrel launch",
    });
    expect(row.canDelete).toBe(false);
  });

  it("a row from a server before call 26 still reads as a task", () => {
    const row = mapLargestAttachmentRow({
      ...base,
      task_id: "t1",
      task_title: "Old",
      can_delete: true,
    });
    expect(row.place).toEqual({ type: "task", taskId: "t1", taskTitle: "Old" });
  });

  it("a chat row without its message is refused (dropped from the list)", () => {
    expect(() =>
      mapLargestAttachmentRow({ ...base, entity_type: "chat_message", channel_id: "c1" }),
    ).toThrow();
  });
});

import { describe, expect, it } from "@rstest/core";

import type { ChatCatchupItem, ChatChannel, ChatMessage, ChatPerson, ChatUnread } from "../model";
import { shapeCatchupWidget } from "./widget";

const ME = "me";
const SOFIA = "sofia";

function channel(id: string, extra: Partial<ChatChannel> = {}): ChatChannel {
  return {
    id,
    workspaceId: "w",
    kind: "channel",
    name: id,
    topic: "",
    isPrivate: false,
    dmKey: null,
    createdBy: null,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    archivedAt: null,
    lastMessageAt: null,
    ...extra,
  };
}

function item(
  id: string,
  channelId: string,
  reason: ChatCatchupItem["reason"],
  minute: number,
  extra: Partial<ChatCatchupItem> = {},
): ChatCatchupItem {
  const at = new Date(Date.UTC(2026, 9, 16, 9, minute)).toISOString();
  return {
    id,
    channelId,
    messageId: `m-${id}`,
    chainRootId: null,
    reason,
    actorId: null,
    createdAt: at,
    laterUntil: null,
    returnedAt: null,
    at,
    ...extra,
  };
}

function message(id: string, authorId: string, body = ""): ChatMessage {
  return {
    id,
    authorId,
    authorKind: "user",
    authorLabel: null,
    body,
    deletedAt: null,
    updatedAt: "2026-10-16T09:00:00Z",
  } as ChatMessage;
}

const PEOPLE: Record<string, ChatPerson> = {
  [ME]: { userId: ME, name: "Alex", avatarUrl: null, role: "member" },
  [SOFIA]: { userId: SOFIA, name: "Sofia", avatarUrl: null, role: "member" },
};
const CHANNELS = {
  acme: channel("acme"),
  dm: channel("dm", { kind: "dm", name: null, dmKey: `${ME},${SOFIA}` }),
};

describe("Catch up widget (HW-25; before it AC11.6, AC15.2)", () => {
  const items = [
    item("a", "acme", "mention", 1),
    item("b", "dm", "dm", 3),
    item("c", "acme", "added", 2, { messageId: null, actorId: SOFIA }),
  ];
  const messages = {
    "m-a": message("m-a", SOFIA, "Can you look at v3?"),
    "m-b": message("m-b", SOFIA, "Agenda for Friday is in the doc"),
  };

  it("lists what's waiting, newest first, in Catch up's words, with what they said (catchW)", () => {
    const view = shapeCatchupWidget({
      items,
      messages,
      channels: CHANNELS,
      unread: {},
      people: PEOPLE,
      selfId: ME,
      anwOn: false,
    });
    expect(view.rows.map((r) => [r.who, r.line, r.snippet])).toEqual([
      ["Sofia", "sent you a message", "Agenda for Friday is in the doc"],
      // A quiet line says nothing more.
      ["Sofia", "added you to acme", ""],
      ["Sofia", "mentioned you, acme", "Can you look at v3?"],
    ]);
    expect(view.rows[0]).toMatchObject({
      id: "b",
      whoId: SOFIA,
      channelId: "dm",
      messageId: "m-b",
      quiet: false,
    });
    expect(view.rows[1]).toMatchObject({ quiet: true, messageId: null });
    // Quiet lines are listed, never counted.
    expect(view.count).toBe(2);
  });

  it("returns every row: the tile fits them by pixels", () => {
    const many = Array.from({ length: 12 }, (_, i) => item(`n${i}`, "acme", "mention", i));
    const view = shapeCatchupWidget({
      items: many,
      messages: {},
      channels: CHANNELS,
      people: PEOPLE,
      selfId: ME,
      anwOn: false,
    });
    expect(view.rows).toHaveLength(12);
    expect(view.count).toBe(12);
  });

  it("leaves the D.I. room out while agents are off", () => {
    const channels = { ...CHANNELS, di: channel("di", { anwRoom: true }) };
    const di = [item("d", "di", "mention", 5), item("a", "acme", "mention", 1)];
    const off = shapeCatchupWidget({
      items: di,
      messages: {},
      channels,
      people: PEOPLE,
      selfId: ME,
      anwOn: false,
    });
    expect(off.rows.map((r) => r.id)).toEqual(["a"]);
    const on = shapeCatchupWidget({
      items: di,
      messages: {},
      channels,
      people: PEOPLE,
      selfId: ME,
      anwOn: true,
    });
    expect(on.rows.map((r) => r.id)).toEqual(["d", "a"]);
  });

  it("says how many are new on an Every-message line", () => {
    const view = shapeCatchupWidget({
      items: [item("e", "acme", "every_message", 1)],
      messages: {},
      channels: CHANNELS,
      unread: { acme: { channelId: "acme", unread: 3 } as ChatUnread },
      people: PEOPLE,
      selfId: ME,
      anwOn: false,
    });
    expect(view.rows[0]).toMatchObject({ who: null, line: "acme, 3 new" });
  });

  it("draws no words from a deleted message", () => {
    const view = shapeCatchupWidget({
      items: [item("a", "acme", "mention", 1)],
      messages: { "m-a": { ...message("m-a", SOFIA, "gone"), deletedAt: "2026-10-16T10:00:00Z" } },
      channels: CHANNELS,
      people: PEOPLE,
      selfId: ME,
      anwOn: false,
    });
    expect(view.rows[0]!.snippet).toBe("");
  });

  it("names nobody it can't read: an item whose message isn't held has no author", () => {
    const view = shapeCatchupWidget({
      items: [item("x", "acme", "mention", 1)],
      messages: {},
      channels: CHANNELS,
      unread: {},
      people: PEOPLE,
      selfId: ME,
      anwOn: false,
    });
    expect(view.rows[0]).toMatchObject({
      who: null,
      whoId: null,
      line: "mentioned you, acme",
      snippet: "",
    });
  });

  it("is empty when nothing waits", () => {
    expect(
      shapeCatchupWidget({
        items: [],
        messages: {},
        channels: CHANNELS,
        unread: {},
        people: PEOPLE,
        selfId: ME,
        anwOn: false,
      }),
    ).toEqual({ rows: [], count: 0 });
  });
});

// HW-21 — On my plate's shaper (W15, specs/home-widgets.md): what waits on
// you, oldest first, from the data that exists (assumption 17): tasks handed or
// assigned to you, mentions and comments on tasks, and chat waiting for you.

import { describe, expect, it } from "@rstest/core";

import type { ChatCatchupItem, ChatChannel, ChatMessage, ChatPerson } from "@/features/chat/model";
import { makeTask } from "@/features/tasks/helpers";
import type { Task, TaskQueueEntry, TaskWaitingEntry } from "@/features/tasks/model";

import {
  mergePlateSignals,
  onMyPlateForHome,
  plateAge,
  type PlateChatData,
  type PlateItem,
  type PlateNotice,
} from "./on-my-plate";

const ME = "u-me";
const ANA = "u-ana";
const JONAS = "u-jonas";
const NOW_MS = Date.parse("2026-10-14T10:00:00Z");
const TODAY = "2026-10-14";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW_MS - ms).toISOString();

const NAMES: Record<string, string> = { [ANA]: "Ana Nowak", [JONAS]: "Jonas Schmidt" };
const personName = (id: string) => NAMES[id] ?? null;
const projectNames = new Map([["b1", "Website relaunch"]]);

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: "w1", bucketId: "b1", title: id, position: id }),
    id,
    creatorId: ANA,
    assigneeId: ME,
    statusCategory: "todo",
    createdAt: ago(10 * DAY),
    ...over,
  };
}

function handoff(
  id: string,
  taskId: string,
  over: Partial<TaskWaitingEntry> = {},
): TaskWaitingEntry {
  return {
    id,
    workspaceId: "w1",
    taskId,
    kind: "person",
    ref: ME,
    label: null,
    since: ago(2 * DAY),
    createdBy: ANA,
    updatedAt: ago(2 * DAY),
    ...over,
  };
}

function notice(
  id: string,
  op: string,
  taskId: string,
  over: Partial<PlateNotice> = {},
): PlateNotice {
  return {
    id,
    op,
    targetType: "task",
    targetId: taskId,
    actorType: "user",
    actorId: JONAS,
    actorLabel: null,
    payload: {},
    createdAt: ago(1 * DAY),
    readAt: null,
    dismissedAt: null,
    ...over,
  };
}

function queued(taskId: string, userId = ME): TaskQueueEntry {
  return {
    id: `${userId}:${taskId}`,
    workspaceId: "w1",
    userId,
    taskId,
    position: "1",
    queuedAt: ago(DAY),
    updatedAt: ago(DAY),
  };
}

function channel(id: string, over: Partial<ChatChannel> = {}): ChatChannel {
  return {
    id,
    workspaceId: "w1",
    kind: "channel",
    name: id,
    topic: "",
    isPrivate: false,
    dmKey: null,
    createdBy: null,
    createdAt: ago(30 * DAY),
    updatedAt: ago(30 * DAY),
    archivedAt: null,
    lastMessageAt: null,
    ...over,
  };
}

function item(
  id: string,
  channelId: string,
  reason: ChatCatchupItem["reason"],
  sinceMs: number,
  over: Partial<ChatCatchupItem> = {},
): ChatCatchupItem {
  const at = new Date(NOW_MS - sinceMs).toISOString();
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
    ...over,
  };
}

function message(id: string, body: string, over: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    workspaceId: "w1",
    channelId: "design",
    parentId: null,
    replyToId: null,
    kind: "message",
    event: null,
    formatVersion: 2,
    authorId: ANA,
    authorKind: "user",
    authorLabel: null,
    body,
    mentionedUserIds: [],
    mentionedTeamIds: [],
    mentionsEveryone: false,
    reactions: {},
    replyCount: 0,
    lastReplyAt: null,
    replyUserIds: [],
    wrappedAt: null,
    wrappedBy: null,
    settledId: null,
    reopenedAt: null,
    reopenedBy: null,
    pinnedAt: null,
    pinnedBy: null,
    decisionAt: null,
    decisionBy: null,
    editedAt: null,
    deletedAt: null,
    clientId: null,
    createdAt: ago(DAY),
    updatedAt: ago(DAY),
    ...over,
  } as ChatMessage;
}

const PEOPLE: ChatPerson[] = [
  { userId: ME, name: "Alex", avatarUrl: null, role: "member" },
  { userId: ANA, name: "Ana Nowak", avatarUrl: null, role: "member" },
  { userId: JONAS, name: "Jonas Schmidt", avatarUrl: null, role: "member" },
];

function chatOf(
  items: ChatCatchupItem[],
  messages: ChatMessage[],
  channels?: ChatChannel[],
): PlateChatData {
  return {
    items,
    messages: Object.fromEntries(messages.map((m) => [m.id, m])),
    people: PEOPLE,
    channels: channels ?? [
      channel("design"),
      channel("dm-ana", { kind: "dm", name: null, dmKey: `${ANA},${ME}` }),
    ],
  };
}

const shape = (over: Partial<Parameters<typeof onMyPlateForHome>[0]> = {}) =>
  onMyPlateForHome({
    me: ME,
    today: TODAY,
    tasks: [],
    queue: [],
    waiting: [],
    notices: [],
    chat: null,
    anwOn: false,
    personName,
    projectNames,
    ...over,
  });

describe("on my plate (HW-21, W15)", () => {
  it("lists a task handed to me: who handed it, what, where, since when, and Open", () => {
    const rows = shape({
      tasks: [task("Review the homepage copy")],
      waiting: [handoff("w1", "Review the homepage copy")],
    });
    expect(rows).toEqual<PlateItem[]>([
      {
        key: "task:Review the homepage copy",
        kind: "task",
        what: "Review the homepage copy",
        who: "Ana Nowak",
        whoId: ANA,
        why: "Handed to you, Website relaunch",
        sinceMs: NOW_MS - 2 * DAY,
        action: "Open",
        target: { type: "task", id: "Review the homepage copy" },
      },
    ]);
  });

  it("leaves out waits on someone else, waits I put on myself, and closed, deleted or unsaved tasks", () => {
    const rows = shape({
      tasks: [
        task("other"),
        task("self"),
        task("done", { statusCategory: "done" }),
        task("gone", { deletedAt: ago(DAY) }),
        task("tmp-1"),
        task("text"),
      ],
      waiting: [
        handoff("w1", "other", { ref: JONAS }),
        handoff("w2", "self", { createdBy: ME }),
        handoff("w3", "done"),
        handoff("w4", "gone"),
        handoff("w5", "tmp-1"),
        handoff("w6", "text", { kind: "text", ref: null, label: "Legal" }),
      ],
    });
    expect(rows).toEqual([]);
  });

  it("lists a task someone assigned to me from their notice, until I take it in", () => {
    const rows = shape({
      tasks: [task("Approve the agenda")],
      notices: [
        notice("n1", "tasks.assigned", "Approve the agenda", {
          actorId: JONAS,
          createdAt: ago(HOUR),
        }),
      ],
    });
    expect(rows).toEqual<PlateItem[]>([
      {
        key: "task:Approve the agenda",
        kind: "task",
        what: "Approve the agenda",
        who: "Jonas Schmidt",
        whoId: JONAS,
        why: "Assigned to you, Website relaunch",
        sinceMs: NOW_MS - HOUR,
        action: "Open",
        target: { type: "task", id: "Approve the agenda" },
      },
    ]);
  });

  it("an assigned task leaves once it's in my Focus, planned for today or later, started, or not mine", () => {
    const ids = [
      "queued",
      "committed",
      "later",
      "started",
      "theirs",
      "open",
      "timed",
      "stale-plan",
    ];
    const rows = shape({
      tasks: [
        task("queued"),
        task("committed", { committedFor: TODAY }),
        task("later", { committedFor: "2026-10-15" }),
        task("started", { statusCategory: "in_progress" }),
        task("theirs", { assigneeId: ANA }),
        task("open"),
        // A calendar time may be the assigner's: it isn't taken in.
        task("timed", { scheduledAt: ago(-DAY) }),
        // Nor is a plan for a day gone by.
        task("stale-plan", { committedFor: "2026-10-01" }),
      ],
      queue: [queued("queued"), queued("open", ANA)],
      notices: ids.map((id, i) => notice(`n${i}`, "tasks.assigned", id)),
    });
    expect(rows.map((r) => r.key).sort()).toEqual(["task:open", "task:stale-plan", "task:timed"]);
  });

  it("an item stays until it's answered: a read notice still counts, a dismissed one doesn't", () => {
    const rows = shape({
      tasks: [task("read"), task("dismissed")],
      notices: [
        notice("n1", "tasks.assigned", "read", { readAt: ago(HOUR) }),
        notice("n2", "tasks.assigned", "dismissed", { dismissedAt: ago(HOUR) }),
      ],
    });
    expect(rows.map((r) => r.key)).toEqual(["task:read"]);
  });

  it("leaves out my own assignments; a grouped notice offers each task it names", () => {
    const rows = shape({
      tasks: [task("mine"), task("a"), task("b"), task("c", { assigneeId: ANA })],
      notices: [
        notice("n1", "tasks.assigned", "mine", { actorId: ME }),
        notice("n2", "tasks.assigned", "a", { payload: { count: 3, task_ids: ["a", "b", "c"] } }),
      ],
    });
    expect(rows.map((r) => r.key).sort()).toEqual(["task:a", "task:b"]);
    expect(rows.every((r) => r.why === "Assigned to you, Website relaunch")).toBe(true);
  });

  it("a comment on my task asks for a reply; a mention in a task says so", () => {
    const rows = shape({
      tasks: [
        task("Q1 hiring plan", { creatorId: ME, assigneeId: JONAS }),
        task("Brief", { assigneeId: JONAS, creatorId: JONAS }),
      ],
      notices: [
        notice("n1", "comments.add", "Q1 hiring plan", { createdAt: ago(2 * HOUR) }),
        notice("n2", "tasks.mentioned", "Brief", { createdAt: ago(3 * HOUR) }),
      ],
    });
    expect(rows.map((r) => [r.what, r.who, r.why, r.action, r.kind])).toEqual([
      ["Brief", "Jonas Schmidt", "Mentioned you, Website relaunch", "Open", "task"],
      ["Q1 hiring plan", "Jonas Schmidt", "Commented on your task", "Reply", "comment"],
    ]);
  });

  it("one row per task, the oldest reason, never my own comment or a closed task's", () => {
    const rows = shape({
      tasks: [task("t1"), task("closed", { statusCategory: "done" })],
      waiting: [handoff("w1", "t1", { since: ago(3 * DAY) })],
      notices: [
        notice("n1", "comments.add", "t1", { createdAt: ago(HOUR) }),
        notice("n2", "comments.add", "t1", { actorId: ME, createdAt: ago(5 * DAY) }),
        notice("n3", "comments.add", "closed"),
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.why).toBe("Handed to you, Website relaunch");
    expect(rows[0]?.sinceMs).toBe(NOW_MS - 3 * DAY);
  });

  it("says only the reason when the project isn't one I can see", () => {
    const rows = shape({
      tasks: [task("t1", { bucketId: "hidden" })],
      waiting: [handoff("w1", "t1")],
    });
    expect(rows[0]?.why).toBe("Handed to you");
  });

  it("names someone who left as a former member", () => {
    const rows = shape({
      tasks: [task("t1")],
      waiting: [handoff("w1", "t1", { createdBy: "u-left" })],
    });
    expect(rows[0]?.who).toBe("A former member");
  });

  it("adds chat waiting for me in Catch up's words: mentions, messages, my team, my chains", () => {
    const chat = chatOf(
      [
        item("a", "design", "mention", 3 * HOUR),
        item("b", "dm-ana", "dm", 20 * 60_000),
        item("c", "design", "team_mention", 4 * HOUR),
        item("d", "design", "reply", 5 * HOUR),
      ],
      [
        message("m-a", "Can you look at v3 of the logo?"),
        message("m-b", "Are we still on for Friday?", { channelId: "dm-ana" }),
        message("m-c", "Team, a look please", { authorId: JONAS }),
        message("m-d", "Done, see above", { authorId: JONAS }),
      ],
    );
    const rows = shape({ chat });
    expect(rows.map((r) => [r.key, r.who, r.what, r.why, r.action, r.kind])).toEqual([
      [
        "chat:d",
        "Jonas Schmidt",
        "Done, see above",
        "Replied in your chain, #design",
        "Reply",
        "chat",
      ],
      [
        "chat:c",
        "Jonas Schmidt",
        "Team, a look please",
        "Mentioned your team, #design",
        "Reply",
        "chat",
      ],
      [
        "chat:a",
        "Ana Nowak",
        "Can you look at v3 of the logo?",
        "Mentioned you, #design",
        "Reply",
        "chat",
      ],
      ["chat:b", "Ana Nowak", "Are we still on for Friday?", "Sent you a message", "Reply", "chat"],
    ]);
    expect(rows[3]?.target).toEqual({ type: "chat", channelId: "dm-ana", messageId: "m-b" });
    expect(rows[3]?.whoId).toBe(ANA);
    expect(rows[3]?.sinceMs).toBe(NOW_MS - 20 * 60_000);
  });

  it("leaves out chat that isn't asked of me, quiet lines, unheld messages and the D.I. room while agents are off", () => {
    const chat = chatOf(
      [
        item("e", "design", "everyone", HOUR),
        item("an", "design", "announcement", HOUR),
        item("ev", "design", "every_message", HOUR),
        item("q", "design", "added", HOUR, { messageId: null, actorId: ANA }),
        item("x", "design", "mention", HOUR, { messageId: "m-missing" }),
        item("anw", "room", "mention", HOUR),
      ],
      [message("m-anw", "From the room", { channelId: "room" })],
      [channel("design"), channel("room", { anwRoom: true })],
    );
    expect(shape({ chat })).toEqual([]);
    expect(shape({ chat, anwOn: true }).map((r) => r.key)).toEqual(["chat:anw"]);
  });

  it("mixes tasks and chat, oldest first", () => {
    const rows = shape({
      tasks: [task("t1")],
      waiting: [handoff("w1", "t1", { since: ago(DAY) })],
      chat: chatOf(
        [item("old", "design", "mention", 2 * DAY), item("new", "design", "mention", HOUR)],
        [message("m-old", "Old"), message("m-new", "New")],
      ),
    });
    expect(rows.map((r) => r.key)).toEqual(["chat:old", "task:t1", "chat:new"]);
  });

  it("shows nothing for nobody signed in", () => {
    expect(shape({ me: null, tasks: [task("t1")], waiting: [handoff("w1", "t1")] })).toEqual([]);
  });

  it("says an age in words, minutes under an hour, hours under a day, days after", () => {
    expect(plateAge(NOW_MS - 20_000, NOW_MS)).toBe("Just now");
    expect(plateAge(NOW_MS - 20 * 60_000, NOW_MS)).toBe("20 min");
    expect(plateAge(NOW_MS - HOUR, NOW_MS)).toBe("1 hour");
    expect(plateAge(NOW_MS - 3 * HOUR, NOW_MS)).toBe("3 hours");
    expect(plateAge(NOW_MS - DAY, NOW_MS)).toBe("1 day");
    expect(plateAge(NOW_MS - 2 * DAY - 5 * HOUR, NOW_MS)).toBe("2 days");
    expect(plateAge(NOW_MS + 60_000, NOW_MS)).toBe("Just now");
  });
});

describe("on my plate's sources as one state (AC5)", () => {
  const fine = { loading: false, error: false, updatedAt: null };
  const blind = { loading: false, error: true, updatedAt: null };
  const kept = (ms: number) => ({ loading: false, error: true, updatedAt: ms });

  it("is fine when every part is, and loading while any part loads", () => {
    expect(mergePlateSignals([fine, fine], 0, NOW_MS)).toEqual(fine);
    expect(mergePlateSignals([fine, { ...fine, loading: true }], 0, NOW_MS).loading).toBe(true);
  });

  it("is a first failure when every part failed with nothing kept", () => {
    expect(mergePlateSignals([blind, blind], 3, NOW_MS)).toEqual(blind);
  });

  it("never shows the empty tray for a part that failed with nothing kept", () => {
    expect(mergePlateSignals([blind, fine], 0, NOW_MS)).toEqual(blind);
  });

  it("shows the other parts' rows as updated now when a part never loaded", () => {
    expect(mergePlateSignals([blind, fine], 2, NOW_MS)).toEqual(kept(NOW_MS));
  });

  it("says updated at the oldest kept value of a failed part", () => {
    const older = NOW_MS - 9 * 60_000;
    expect(mergePlateSignals([kept(older), kept(NOW_MS - 60_000), fine], 0, NOW_MS)).toEqual(
      kept(older),
    );
    expect(mergePlateSignals([kept(older), blind], 1, NOW_MS)).toEqual(kept(older));
  });
});

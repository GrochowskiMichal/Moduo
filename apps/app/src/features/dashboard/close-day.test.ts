// HW-16 — Close the day's shaper (W53, specs/home-widgets.md): what's still
// open at the end of the day across modules, each with its one step.

import { describe, expect, it } from "@rstest/core";

import type { DayItem } from "@/features/calendar/today";
import type { ChatCatchupItem, ChatChannel, ChatMessage, ChatPerson } from "@/features/chat/model";
import { makeTask } from "@/features/tasks/helpers";
import type { WaitingMail } from "@/features/tasks/home-waiting";
import type { Task } from "@/features/tasks/model";

import {
  type CatchupChatData,
  CLOSE_DAY_STEP,
  closeDayConfig,
  type CloseDayInput,
  closeDayItems,
  closedToday,
  closePatch,
  meetingIdsOf,
  REOPEN_PATCH,
  tomorrowAt,
} from "./close-day";

const ME = "u-me";
const ANA = "u-ana";
// Monday 14 December 2026, 18:00 local (the studio's evening).
const NOW = new Date(2026, 11, 14, 18, 0).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (h: number, m = 0, dayOffset = 0) => new Date(2026, 11, 14 + dayOffset, h, m).getTime();
const iso = (ms: number) => new Date(ms).toISOString();

const clock = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const pastDay = (ms: number, nowMs: number) =>
  Math.round((nowMs - ms) / DAY) <= 1 ? "Yesterday" : "Earlier";

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: "w1", bucketId: "ops", title: id, position: id }),
    id,
    creatorId: ME,
    assigneeId: ME,
    statusCategory: "todo",
    ...over,
  };
}

function meeting(id: string, start: number, end: number, over: Partial<DayItem> = {}): DayItem {
  return {
    key: `${id}@${start}`,
    kind: "meeting",
    entityType: "event",
    entityId: id,
    title: id,
    startMs: start,
    endMs: end,
    where: "",
    hue: null,
    joinUrl: null,
    ...over,
  };
}

function item(
  id: string,
  reason: ChatCatchupItem["reason"],
  when: number,
  over: Partial<ChatCatchupItem> = {},
): ChatCatchupItem {
  return {
    id,
    channelId: "design",
    messageId: `m-${id}`,
    chainRootId: null,
    reason,
    actorId: ANA,
    createdAt: iso(when),
    laterUntil: null,
    returnedAt: null,
    at: iso(when),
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
    authorId: ANA,
    body,
    deletedAt: null,
    createdAt: iso(NOW - HOUR),
    updatedAt: iso(NOW - HOUR),
    ...over,
  } as ChatMessage;
}

const PEOPLE: ChatPerson[] = [
  { userId: ME, name: "Alex", avatarUrl: null, role: "member" },
  { userId: ANA, name: "Ana", avatarUrl: null, role: "member" },
];

function channel(id: string, over: Partial<ChatChannel> = {}): ChatChannel {
  return { id, kind: "channel", name: id, dmKey: null, archivedAt: null, ...over } as ChatChannel;
}

function chatOf(items: ChatCatchupItem[], messages: ChatMessage[]): CatchupChatData {
  return {
    items,
    messages: Object.fromEntries(messages.map((m) => [m.id, m])),
    people: PEOPLE,
    channels: [
      channel("design"),
      channel("dm-ana", { kind: "dm", name: null }),
      channel("room", { anwRoom: true }),
    ],
  };
}

function mail(threadId: string, over: Partial<WaitingMail> = {}): WaitingMail {
  return {
    threadId,
    subject: "invoice question",
    who: "Jonas Schmidt",
    whoEmail: "jonas@northwind.pl",
    sinceMs: NOW - 2 * DAY,
    dueMs: at(9),
    ...over,
  };
}

const shape = (over: Partial<CloseDayInput> = {}) =>
  closeDayItems({
    me: ME,
    tasks: [],
    projectNames: new Map([["ops", "Operations"]]),
    mail: null,
    chat: null,
    anwOn: false,
    day: [],
    meetingNotes: null,
    nowMs: NOW,
    clock,
    pastDay,
    ...over,
  });

describe("close the day: open items (HW-16, W53)", () => {
  it("rolls your open tasks whose scheduled time has passed (the tasks_drift rule)", () => {
    const rows = shape({
      tasks: [
        task("Review the Q1 hiring plan comments", { scheduledAt: iso(at(9, 30)) }),
        task("Later tonight", { scheduledAt: iso(at(20)) }),
        task("Done already", { scheduledAt: iso(at(9)), statusCategory: "done" }),
        task("Ana's own", { scheduledAt: iso(at(9)), assigneeId: ANA }),
        task("Gone", { scheduledAt: iso(at(9)), deletedAt: iso(NOW) }),
        task("No time", { scheduledAt: null }),
        task("From yesterday", { scheduledAt: iso(at(15, 0, -1)), bucketId: "nowhere" }),
      ],
    });
    expect(rows.map((r) => [r.key, r.title, r.first, r.detail, CLOSE_DAY_STEP[r.kind]])).toEqual([
      ["task:From yesterday", "From yesterday", "Yesterday", "Task", "Tomorrow"],
      [
        "task:Review the Q1 hiring plan comments",
        "Review the Q1 hiring plan comments",
        "09:30",
        "Task in Operations",
        "Tomorrow",
      ],
    ]);
    expect(rows[1]?.scheduledAt).toBe(iso(at(9, 30)));
  });

  it("a task with no assignee is its creator's", () => {
    const rows = shape({
      tasks: [task("Mine by making it", { scheduledAt: iso(at(10)), assigneeId: null })],
    });
    expect(rows.map((r) => r.key)).toEqual(["task:Mine by making it"]);
  });

  it("lists mail whose reminder is due by tonight, with whom and how long", () => {
    const rows = shape({
      mail: [
        mail("t1"),
        mail("t2", { dueMs: at(9, 0, 1), subject: "Not yet" }),
        mail("t3", { who: "No reply yet", whoEmail: null, subject: "Quote", dueMs: undefined }),
      ],
    });
    expect(rows.map((r) => [r.key, r.title, r.first, r.detail, CLOSE_DAY_STEP[r.kind]])).toEqual([
      ["mail:t1", "Jonas Schmidt: invoice question", "2 days", "No reply yet", "Reply"],
      ["mail:t3", "Quote", "2 days", "No reply yet", "Reply"],
    ]);
  });

  it("leaves mail out on the web (no engine)", () => {
    expect(shape({ mail: null })).toEqual([]);
  });

  it("lists chat asked of you, in the message's words, and leaves the rest out", () => {
    const chat = chatOf(
      [
        item("a", "mention", at(14, 10)),
        item("b", "dm", at(15), { channelId: "dm-ana" }),
        item("c", "everyone", at(15)),
        item("d", "mention", at(15), { laterUntil: iso(NOW + HOUR) }),
        item("e", "mention", at(15), { messageId: "m-missing" }),
        item("f", "mention", at(15), { channelId: "room" }),
      ],
      [
        message("m-a", "can you look at v3?"),
        message("m-b", "Are we on for Friday?", { channelId: "dm-ana" }),
        message("m-c", "Everyone"),
        message("m-d", "Later"),
        message("m-f", "From the room", { channelId: "room" }),
      ],
    );
    const rows = shape({ chat });
    expect(rows.map((r) => [r.key, r.title, r.first, r.detail, CLOSE_DAY_STEP[r.kind]])).toEqual([
      ["chat:a", "Ana in #design: can you look at v3?", "14:10", "Asked you in chat", "Reply"],
      ["chat:b", "Ana: Are we on for Friday?", "15:00", "Sent you a message", "Reply"],
    ]);
    expect(rows[0]?.chat).toEqual({ channelId: "design", messageId: "m-a" });
    // The D.I. room shows while agents are on.
    expect(shape({ chat, anwOn: true }).map((r) => r.key)).toContain("chat:f");
  });

  it("lists today's meetings that are over and have no note, once each", () => {
    const day = [
      meeting("Northwind check-in", at(11, 30), at(12)),
      meeting("Northwind check-in", at(11, 30), at(12)),
      meeting("Has notes", at(9), at(10)),
      meeting("Still on", at(17, 30), at(18, 30)),
      meeting("Not read", at(8), at(9)),
      meeting("Lunch", at(12), at(13), { kind: "personal" }),
    ];
    const rows = shape({
      day,
      meetingNotes: {
        read: ["Northwind check-in", "Has notes", "Still on", "Lunch"],
        withNotes: ["Has notes"],
      },
    });
    expect(rows.map((r) => [r.key, r.title, r.first, r.detail, CLOSE_DAY_STEP[r.kind]])).toEqual([
      [
        `meeting:Northwind check-in@${at(11, 30)}`,
        "Northwind check-in",
        "11:30",
        "Meeting with no notes",
        "Add notes",
      ],
    ]);
    expect(rows[0]?.id).toBe("Northwind check-in");
    // Not read yet: nothing claimed.
    expect(shape({ day, meetingNotes: null })).toEqual([]);
  });

  it("mixes everything, oldest first", () => {
    const rows = shape({
      tasks: [task("t", { scheduledAt: iso(at(13)) })],
      mail: [mail("m", { sinceMs: at(9) })],
      chat: chatOf([item("c", "mention", at(14, 10))], [message("m-c", "hi")]),
      day: [meeting("meet", at(11), at(11, 30))],
      meetingNotes: { read: ["meet"], withNotes: [] },
    });
    expect(rows.map((r) => r.kind)).toEqual(["mail", "meeting", "task", "chat"]);
  });

  it("shows nothing for nobody signed in but the mail and the meetings", () => {
    expect(shape({ me: null, tasks: [task("t", { scheduledAt: iso(at(9)) })] })).toEqual([]);
  });

  it("asks only about today's meetings", () => {
    expect(
      meetingIdsOf([
        meeting("a", at(9), at(10)),
        meeting("a", at(9), at(10)),
        meeting("b", at(12), at(13), { kind: "block" }),
      ]),
    ).toEqual(["a"]);
  });
});

describe("close the day: rolling and the closed day (HW-16)", () => {
  it("moves a task to the same time tomorrow", () => {
    const to = new Date(tomorrowAt(iso(at(9, 30, -2)), NOW));
    expect([to.getDate(), to.getHours(), to.getMinutes()]).toEqual([15, 9, 30]);
  });

  it("is closed today only, and opens again the next morning", () => {
    const patch = closePatch(NOW);
    const config = closeDayConfig(patch);
    expect(closedToday(config, NOW + HOUR)).toBe(NOW);
    expect(closedToday(config, at(7, 0, 1))).toBeNull();
    expect(closedToday(closeDayConfig({ ...patch, ...REOPEN_PATCH }), NOW)).toBeNull();
    expect(closedToday(closeDayConfig({ closedOn: 4, closedAt: "x" }), NOW)).toBeNull();
  });
});

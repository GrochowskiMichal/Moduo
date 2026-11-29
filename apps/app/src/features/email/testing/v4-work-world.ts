// The v4 fixture's stand-in for Tasks and Chat behind Assign (@), Discuss in chat (⇧D)
// and a drop (specs/mail-v4.md §9, MV4-10; #assign, #chat, #drag, #drop-channel,
// 2a:sheets-postfail). Loaded on demand by `v4/use-v4-work.tsx`, so it stays out of the
// main bundle. Nothing leaves the page: assignments, posts and links are kept in memory
// (the lab's log), and `postFails` makes the first post fail, as 2a:sheets-postfail draws.

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { V4ChatPlace, V4DropTarget, V4Teammate, V4WorkPort } from "../v4/work-port";
import { chatBody } from "../v4/work-port";

export type V4WorkLog = {
  assigned: {
    threadId: string;
    to: string;
    note: string;
    excerpt: string;
    dueDate: string | null;
  }[];
  posts: { threadIds: string[]; to: string; body: string; messageId: string }[];
  links: { threadId: string; target: string }[];
};

/** Your team (Northwind Studio). Ola has no Mail: she gets a task, never the email. */
const TEAMMATES: readonly V4Teammate[] = [
  { id: "fixture:tom", name: "Tomasz Nowak", pronoun: "he" },
  { id: "fixture:lena", name: "Lena Park", pronoun: "she" },
  { id: "fixture:ola", name: "Ola Wiśniewska", pronoun: "she" },
];

const CHANNELS: readonly V4ChatPlace[] = [
  { id: "fixture:kestrel", name: "#kestrel", kind: "channel" },
  { id: "fixture:fjordline", name: "#fjordline", kind: "channel" },
  { id: "fixture:studio", name: "#studio", kind: "channel" },
];

/** Each client's channel, by the sender's domain. */
const CLIENT_CHANNEL: Readonly<Record<string, string>> = {
  "kestrel.example": "fixture:kestrel",
  "fjordline.example": "fixture:fjordline",
};

/** What #drag draws in the panel for Ana's spring campaign email. */
function anaTargets(): V4DropTarget[] {
  const fjord = CHANNELS[1] as V4ChatPlace;
  return [
    {
      kind: "task",
      entity: { type: "task", id: "fixture:hero" },
      label: "Hero photos",
      meta: "Fri",
    },
    {
      kind: "project",
      entity: { type: "bucket", id: "fixture:spring" },
      label: "Fjordline: Spring campaign",
      meta: "",
    },
    {
      kind: "note",
      entity: { type: "note", id: "fixture:brief" },
      label: "Spring campaign brief",
      meta: "",
    },
    {
      kind: "chat",
      entity: { type: "chat_channel", id: fjord.id },
      label: fjord.name,
      meta: "channel",
      place: fjord,
    },
    {
      kind: "contact",
      entity: { type: "contact", id: "fixture:ana" },
      label: "Ana Ruiz",
      meta: "",
    },
  ];
}

let log: V4WorkLog = { assigned: [], posts: [], links: [] };

/** The lab's record of what the stand-in did (tests read it). */
export function v4WorkLog(): V4WorkLog {
  return log;
}

export function resetV4WorkLogForTest(): void {
  log = { assigned: [], posts: [], links: [] };
}

export function createFixtureWork(scenario: readonly string[]): V4WorkPort {
  let failsLeft = scenario.includes("postFails") ? 1 : 0;
  return {
    teammates: async () => [...TEAMMATES],
    places: async () => [
      ...CHANNELS,
      ...TEAMMATES.map((t): V4ChatPlace => ({ id: t.id, name: t.name, kind: "person" })),
    ],
    async assign(row, input) {
      const entry = {
        threadId: row.threadId,
        to: input.to.name,
        note: input.note,
        excerpt: input.excerpt,
        dueDate: input.dueDate,
      };
      log.assigned.push(entry);
      return async () => {
        if (scenario.includes("undoFails")) throw new Error("Tasks didn't answer.");
        log.assigned = log.assigned.filter((x) => x !== entry);
      };
    },
    async post(rows, input) {
      if (failsLeft > 0) {
        failsLeft -= 1;
        throw new Error("Chat didn't answer.");
      }
      log.posts.push({
        threadIds: rows.map((r) => r.threadId),
        to: input.to.name,
        body: chatBody(
          input.message,
          rows.map((r, i) => ({
            refId: `fixture-ref-${r.threadId}`,
            subject: r.subject,
            sender: input.senders[i] ?? "",
          })),
          input.excerpt,
        ),
        messageId: input.messageId,
      });
    },
    async link(rows, target) {
      const made = rows.map((r) => ({ threadId: r.threadId, target: target.label }));
      log.links.push(...made);
      return {
        undo: async () => {
          log.links = log.links.filter((x) => !made.includes(x));
        },
        failed: 0,
      };
    },
    dropTargets: (threadId) => (threadId === "v4:t1" ? anaTargets() : null),
    placeFor(row: MailThreadRow) {
      const from = row.senders[row.senders.length - 1]?.email ?? "";
      return CLIENT_CHANNEL[from.split("@")[1] ?? ""] ?? null;
    },
  };
}

/**
 * HW-24 — Board on Home (W52, specs/home-widgets.md): the Board read
 * (`AnwBoard`, ANW-12) shaped into the studio's two lists (`boardW`,
 * studio-group2.js). Pure: the tile and its expanded view draw these rows.
 *
 *   Waiting for you   changes and new tasks to approve and questions for you,
 *                     newest first, each with its agent, its age and its one
 *                     action (Review or Reply), which opens its message.
 *   At work           one row per agent, drawn like a person (H41 b): what it
 *                     holds folded into its row (H68 a, "Working on A, B"),
 *                     else its progress line, "Working", "Available now" or
 *                     "Idle".
 *
 * An agent reads as its name alone, as drawn: Crew's "Kestrel · Mike" carries
 * a middle dot, which Home never shows (AC14), and agent names are unique in a
 * workspace.
 */

import type { DiColor, DiFace } from "@contracts/vocabularies";

import { waitingAge } from "@/features/tasks/home-waiting";
import type { AnwBoard } from "@/lib/runtime.types.anw";

/** An agent as a row draws it: its face on its colour, keyed by its person. */
export type BoardAgent = {
  /** The D.I.'s id. */
  id: string;
  name: string;
  /** Its person's id (the colour when the agent has none); null for a removed agent. */
  personId: string | null;
  /** The live agent's face and colour; null for a removed or unknown one (the "D.I." avatar). */
  look: { face: DiFace | null; color: DiColor | null } | null;
};

export type BoardWaitKind = "change" | "new-task" | "question";

/** One thing waiting for you. */
export type BoardWaitRow = {
  /** Unique across both kinds: `p:<id>` or `q:<id>`. */
  key: string;
  kind: BoardWaitKind;
  agent: BoardAgent;
  /** The main line: the item's title, "New task: …", or the question. */
  what: string;
  /** The second line, after the agent: "A change to approve", "A question for you". */
  detail: string;
  /** How long it has waited: "12 min", "1 hour". */
  age: string;
  /** Its one action, which opens its message in the agent's channel. */
  action: "Review" | "Reply";
  channelId: string;
  messageId: string;
};

/** Where an at-work row goes: the first item it holds, else the agents' channel. */
export type BoardOpen =
  | { kind: "item"; entityType: "task" | "event"; entityId: string }
  | { kind: "channel"; channelId: string }
  | null;

/** One agent at work. */
export type BoardAtRow = {
  key: string;
  agent: BoardAgent;
  /** What it's on: "Working on Plan next week", "Available now". */
  doing: string;
  open: BoardOpen;
};

export type BoardShape = {
  waiting: BoardWaitRow[];
  atWork: BoardAtRow[];
};

export const BOARD_DETAIL: Record<BoardWaitKind, string> = {
  change: "A change to approve",
  "new-task": "A new task to approve",
  question: "A question for you",
};

const untitled = (entityType: string) =>
  entityType === "event" ? "Untitled event" : "Untitled task";

const ms = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
};

/** The two lists, from the Board read. */
export function shapeBoard(board: AnwBoard, nowMs: number): BoardShape {
  const live = new Map(board.dis.map((d) => [d.id, d]));
  const agentOf = (diId: string, stored: string): BoardAgent => {
    const d = live.get(diId);
    if (!d) return { id: diId, name: stored || "An agent", personId: null, look: null };
    return {
      id: d.id,
      name: d.name,
      personId: d.principalId,
      look: { face: d.face, color: d.color },
    };
  };

  const waiting: (BoardWaitRow & { at: number })[] = [
    ...board.approvals.map((a) => {
      const kind: BoardWaitKind = a.entityId ? "change" : "new-task";
      const title = a.title?.trim() || untitled(a.entityType);
      return {
        key: `p:${a.id}`,
        kind,
        agent: agentOf(a.diId, a.diName),
        what: kind === "new-task" ? `New task: ${title}` : title,
        detail: BOARD_DETAIL[kind],
        age: waitingAge(ms(a.createdAt), nowMs),
        action: "Review" as const,
        channelId: a.channelId,
        messageId: a.messageId,
        at: ms(a.createdAt),
      };
    }),
    ...board.questions.map((q) => ({
      key: `q:${q.id}`,
      kind: "question" as const,
      agent: agentOf(q.diId, q.diName),
      what: q.question.trim() || "A question",
      detail: BOARD_DETAIL.question,
      age: waitingAge(ms(q.createdAt), nowMs),
      action: "Reply" as const,
      channelId: q.channelId,
      messageId: q.messageId,
      at: ms(q.createdAt),
    })),
  ];
  // Newest first, as drawn; ties by key so the order never flickers.
  waiting.sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const held = new Map<string, AnwBoard["leases"]>();
  for (const l of board.leases) held.set(l.diId, [...(held.get(l.diId) ?? []), l]);

  const atWork: BoardAtRow[] = board.dis.map((d) => {
    const leases = held.get(d.id) ?? [];
    const first = leases[0];
    const doing =
      leases.length > 0
        ? `Working on ${leases.map((l) => l.title?.trim() || untitled(l.entityType)).join(", ")}`
        : d.activity?.trim() || (d.working ? "Working" : d.availableNow ? "Available now" : "Idle");
    const open: BoardOpen = first
      ? { kind: "item", entityType: first.entityType, entityId: first.entityId }
      : board.channelId
        ? { kind: "channel", channelId: board.channelId }
        : null;
    return { key: d.id, agent: agentOf(d.id, d.name), doing, open };
  });

  return { waiting: waiting.map(({ at: _at, ...row }) => row), atWork };
}

/**
 * The narrow tile's one line of who's at work: "Scout, Ledger and Atlas at
 * work", in two parts: `names` may be cut where the line is tight, `tail`
 * (the count and "at work") never is. Null with nobody.
 */
export function atWorkLine(names: readonly string[]): { names: string; tail: string } | null {
  if (names.length === 0) return null;
  // Past four names the line names three and counts the rest (never "and 1 more").
  if (names.length > 4) {
    return { names: names.slice(0, 3).join(", "), tail: ` and ${names.length - 3} more at work` };
  }
  const list =
    names.length === 1
      ? names[0]!
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return { names: list, tail: " at work" };
}

/** The line's words whole: "Scout, Ledger and Atlas at work". */
export const atWorkText = (line: { names: string; tail: string }): string =>
  `${line.names}${line.tail}`;

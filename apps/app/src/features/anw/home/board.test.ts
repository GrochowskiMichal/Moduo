// HW-24 — Board's shaper (W52): what waits for you, newest first, with the
// studio's words and each row's one action; who's at work, with what an agent
// holds folded into its row (H68 a); an agent's name alone, never "· Person".

import { describe, expect, it } from "@rstest/core";

import type { AnwBoard } from "@/lib/runtime.types.anw";

import { atWorkLine, atWorkText, shapeBoard } from "./board";

const NOW = Date.parse("2026-12-15T10:00:00Z");
const minAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

const BOARD: AnwBoard = {
  channelId: "room",
  dis: [
    {
      id: "scout",
      principalId: "u1",
      name: "Scout",
      face: "f3",
      color: "amber",
      person: "Mike",
      working: true,
      activity: "Reading the brief",
      availableNow: false,
    },
    {
      id: "ledger",
      principalId: "u2",
      name: "Ledger",
      face: "f5",
      color: null,
      person: "Maciej",
      working: true,
      activity: null,
      availableNow: false,
    },
    {
      id: "atlas",
      principalId: "u2",
      name: "Atlas",
      face: "f8",
      color: "teal",
      person: "Maciej",
      working: false,
      activity: null,
      availableNow: true,
    },
    {
      id: "rook",
      principalId: "u3",
      name: "Rook",
      face: "f1",
      color: "blue",
      person: null,
      working: false,
      activity: null,
      availableNow: false,
    },
  ],
  leases: [
    {
      entityType: "task",
      entityId: "t1",
      title: "Plan next week",
      diId: "scout",
      diName: "Scout",
      expiresAt: minAgo(-5),
    },
    {
      entityType: "task",
      entityId: "t2",
      title: "Invoice Acme",
      diId: "ledger",
      diName: "Ledger",
      expiresAt: minAgo(-5),
    },
    {
      entityType: "event",
      entityId: "e1",
      title: null,
      diId: "ledger",
      diName: "Ledger",
      expiresAt: minAgo(-5),
    },
  ],
  approvals: [
    {
      id: "p1",
      diId: "scout",
      diName: "D.I. Mike",
      entityType: "task",
      entityId: "t3",
      title: "Draft the January newsletter",
      messageId: "m1",
      channelId: "room",
      createdAt: minAgo(12),
    },
    {
      id: "p2",
      diId: "gone",
      diName: "Kestrel",
      entityType: "task",
      entityId: null,
      title: "Chase the Northwind invoice",
      messageId: "m2",
      channelId: "room",
      createdAt: minAgo(60),
    },
  ],
  questions: [
    {
      id: "q1",
      diId: "ledger",
      diName: "Ledger",
      question: "Which rate for the Acme invoice: 2025's or 2026's?",
      entityType: null,
      entityId: null,
      messageId: "m3",
      channelId: "room",
      dueAt: null,
      createdAt: minAgo(35),
    },
  ],
};

describe("shapeBoard: waiting for you", () => {
  it("merges approvals and questions, newest first, in the studio's words", () => {
    const { waiting } = shapeBoard(BOARD, NOW);
    expect(waiting.map((r) => [r.what, r.agent.name, r.detail, r.age, r.action])).toEqual([
      ["Draft the January newsletter", "Scout", "A change to approve", "12 min", "Review"],
      [
        "Which rate for the Acme invoice: 2025's or 2026's?",
        "Ledger",
        "A question for you",
        "35 min",
        "Reply",
      ],
      [
        "New task: Chase the Northwind invoice",
        "Kestrel",
        "A new task to approve",
        "1 hour",
        "Review",
      ],
    ]);
    expect(waiting.map((r) => r.messageId)).toEqual(["m1", "m3", "m2"]);
  });

  it("draws a live agent with its face and colour; a removed one with its stored name and no face", () => {
    const { waiting } = shapeBoard(BOARD, NOW);
    expect(waiting[0]!.agent).toEqual({
      id: "scout",
      name: "Scout",
      personId: "u1",
      look: { face: "f3", color: "amber" },
    });
    expect(waiting[2]!.agent).toEqual({ id: "gone", name: "Kestrel", personId: null, look: null });
  });

  it("never names an agent with a middle dot", () => {
    const shape = shapeBoard(BOARD, NOW);
    const words = [
      ...shape.waiting.flatMap((r) => [r.what, r.agent.name, r.detail, r.age]),
      ...shape.atWork.flatMap((r) => [r.agent.name, r.doing]),
    ];
    expect(words.some((w) => w.includes("·"))).toBe(false);
  });
});

describe("shapeBoard: at work", () => {
  it("folds what an agent holds into its row (H68 a), else its line or its state", () => {
    const { atWork } = shapeBoard(BOARD, NOW);
    expect(atWork.map((r) => [r.agent.name, r.doing])).toEqual([
      ["Scout", "Working on Plan next week"],
      ["Ledger", "Working on Invoice Acme, Untitled event"],
      ["Atlas", "Available now"],
      ["Rook", "Idle"],
    ]);
  });

  it("a row opens the first item it holds, else the agents' channel", () => {
    const { atWork } = shapeBoard(BOARD, NOW);
    expect(atWork[0]!.open).toEqual({ kind: "item", entityType: "task", entityId: "t1" });
    expect(atWork[2]!.open).toEqual({ kind: "channel", channelId: "room" });
    expect(shapeBoard({ ...BOARD, channelId: null }, NOW).atWork[3]!.open).toBeNull();
  });

  it("an agent with no lease shows its progress line, else Working", () => {
    const board: AnwBoard = { ...BOARD, leases: [] };
    const { atWork } = shapeBoard(board, NOW);
    expect(atWork[0]!.doing).toBe("Reading the brief");
    expect(atWork[1]!.doing).toBe("Working");
  });
});

describe("atWorkLine", () => {
  const text = (names: string[]) => {
    const line = atWorkLine(names);
    return line ? atWorkText(line) : null;
  };

  it("keeps the count and 'at work' apart from the names, which may be cut", () => {
    expect(atWorkLine(["A", "B", "C", "D", "E"])).toEqual({
      names: "A, B, C",
      tail: " and 2 more at work",
    });
    expect(atWorkLine(["Scout", "Ledger"])).toEqual({
      names: "Scout and Ledger",
      tail: " at work",
    });
  });

  it("names everyone, then counts past four (never one more)", () => {
    expect(atWorkLine([])).toBeNull();
    expect(text(["Scout"])).toBe("Scout at work");
    expect(text(["Scout", "Ledger", "Atlas"])).toBe("Scout, Ledger and Atlas at work");
    expect(text(["A", "B", "C", "D"])).toBe("A, B, C and D at work");
    expect(text(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 more at work");
  });
});

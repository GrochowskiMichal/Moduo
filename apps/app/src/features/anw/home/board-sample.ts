/**
 * HW-24 — the studio's Board (`BOARDW`, `BOARDA`, `BOARDH` in
 * studio-group2.js) as a Board read: Scout, Ledger and Atlas, two changes to
 * approve and a question. The gallery's preview and the stories draw it.
 */

import type { AnwBoard } from "@/lib/runtime.types.anw";

type Di = AnwBoard["dis"][number];

const di = (id: string, name: string, over: Partial<Di> = {}): Di => ({
  id,
  principalId: `person-${id}`,
  name,
  face: "f1",
  color: null,
  person: null,
  working: false,
  activity: null,
  availableNow: false,
  ...over,
});

/** The studio's board, its ages counted back from `nowMs`. */
export function boardSample(nowMs: number, extraAgents = 0): AnwBoard {
  const ago = (min: number) => new Date(nowMs - min * 60_000).toISOString();
  const room = "sample-room";
  const extra = Array.from({ length: extraAgents }, (_, i) =>
    di(`x${i}`, ["Wren", "Kestrel", "Rook", "Heron", "Finch", "Otter"][i % 6]!, {
      face: (["f2", "f4", "f6", "f7", "f9", "f10"] as const)[i % 6]!,
      availableNow: i % 2 === 0,
    }),
  );
  return {
    channelId: room,
    dis: [
      di("scout", "Scout", { face: "f3", color: "amber", working: true }),
      di("ledger", "Ledger", { face: "f5", color: "violet", working: true }),
      di("atlas", "Atlas", { face: "f8", color: "teal", availableNow: true }),
      ...extra,
    ],
    leases: [
      {
        entityType: "task",
        entityId: "plan",
        title: "Plan next week",
        diId: "scout",
        diName: "Scout",
        expiresAt: ago(-10),
      },
      {
        entityType: "task",
        entityId: "invoice",
        title: "Invoice Acme",
        diId: "ledger",
        diName: "Ledger",
        expiresAt: ago(-10),
      },
      {
        entityType: "task",
        entityId: "launch",
        title: "Launch phase one",
        diId: "ledger",
        diName: "Ledger",
        expiresAt: ago(-10),
      },
    ],
    approvals: [
      {
        id: "move",
        diId: "scout",
        diName: "Scout",
        entityType: "task",
        entityId: "newsletter",
        title: "Draft the January newsletter",
        messageId: "m-move",
        channelId: room,
        createdAt: ago(12),
      },
      {
        id: "new",
        diId: "scout",
        diName: "Scout",
        entityType: "task",
        entityId: null,
        title: "Chase the Northwind invoice",
        messageId: "m-new",
        channelId: room,
        createdAt: ago(60),
      },
    ],
    questions: [
      {
        id: "rate",
        diId: "ledger",
        diName: "Ledger",
        question: "Which rate for the Acme invoice: 2025's or 2026's?",
        entityType: null,
        entityId: null,
        messageId: "m-rate",
        channelId: room,
        dueAt: null,
        createdAt: ago(35),
      },
    ],
  };
}

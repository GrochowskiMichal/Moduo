// MV4-2: what the v4 list draws, without a DOM (specs/mail-v4.md §2, AC12, AC15, AC70).

import { describe, expect, it } from "@rstest/core";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { foldGroupedSenders } from "../views/newsletter-groups";
import {
  buildCards,
  buildSectionItems,
  sectionFirst,
  sectionOf,
  sectionStep,
  v4Flags,
  v4NavigableIds,
  v4SpokenName,
  v4Who,
} from "./list-model";
import { pickedPeople, selectionSummary } from "./selection";

const NOW = new Date(2025, 10, 25, 15, 0).getTime();

function row(id: string, over: Partial<MailThreadRow> = {}): MailThreadRow {
  return {
    threadId: id,
    accountId: "a",
    subject: `Subject ${id}`,
    snippet: "",
    senders: [{ name: `Person ${id}`, email: `${id}@x.example` }],
    lastDateMs: NOW - Number(id.replace(/\D/g, "") || 0) * 60_000,
    messageCount: 1,
    unread: false,
    pinned: false,
    hasAttachments: false,
    hasInvite: false,
    tab: "personal",
    priority: false,
    muted: false,
    snoozedUntilMs: null,
    ...over,
  };
}

const ME = new Set(["me@x.example"]);

describe("the row's name (as drawn)", () => {
  it("names the newest person who isn't you, never the chain", () => {
    const r = row("1", {
      senders: [
        { name: "Tomasz Nowak", email: "t@x.example" },
        { name: "Ana Ruiz", email: "ana@x.example" },
      ],
    });
    expect(v4Who(r, ME)).toBe("Ana Ruiz");
    const replied = row("2", {
      senders: [
        { name: "Dana Whitfield", email: "d@x.example" },
        { name: "Maciej", email: "me@x.example" },
      ],
    });
    expect(v4Who(replied, ME)).toBe("Dana Whitfield");
  });

  it("names the two newest of a big conversation and counts the rest (+38)", () => {
    const crowd = Array.from({ length: 38 }, (_, i) => ({
      name: `G${i}`,
      email: `g${i}@x.example`,
    }));
    const r = row("1", {
      senders: [
        ...crowd,
        { name: "Alexandra Konstantinidou-Whitfield", email: "al@x.example" },
        { name: "Dana Whitfield", email: "d@x.example" },
      ],
    });
    expect(v4Who(r, ME)).toBe("Dana Whitfield, Alexandra Konstantinidou-Whitfield +38");
  });
});

describe("flags and the spoken name", () => {
  it("an agent's draft from the engine's row reads Agent draft (MV4-11)", () => {
    const flags = v4Flags({ ...row("1"), agentDraftBy: "Claude" }, undefined, NOW);
    expect(flags).toEqual([{ id: "agent", text: "Agent draft", hot: true }]);
  });

  it("draws task, assignee, file, invite, agent and group in order", () => {
    const r = row("1", { hasAttachments: true });
    const flags = v4Flags(
      r,
      {
        task: { due: "2025-11-28" },
        assignedTo: "Tomasz",
        attachment: "PDF",
        inviteAtMs: new Date(2025, 10, 27, 14, 0).getTime(),
        agentDraft: true,
      },
      NOW,
      4,
    );
    expect(flags.map((f) => f.id)).toEqual([
      "task",
      "assigned",
      "attachment",
      "invite",
      "agent",
      "grouped",
    ]);
    expect(flags[0]!.text).toMatch(/^Task due /);
    expect(flags[1]!.text).toBe("Assigned to Tomasz");
    expect(flags[2]!.text).toBe("PDF");
    expect(flags[5]!.text).toBe("4 grouped");
    expect(flags.find((f) => f.id === "agent")?.hot).toBe(true);
  });

  it("reads the parts with commas, never run together (AC70)", () => {
    const r = row("1", { unread: true, messageCount: 4 });
    const name = v4SpokenName({
      who: "Ana Ruiz",
      row: r,
      when: "10:42",
      subject: "Spring campaign",
      flags: [{ id: "task", text: "Task due Fri" }],
      account: "Northwind Studio",
    });
    expect(name).toBe(
      "Ana Ruiz, unread, 4 messages, 10:42, Spring campaign, Task due Fri, Northwind Studio",
    );
  });
});

describe("grouped senders (7 a)", () => {
  const gh = (id: string) =>
    row(id, { tab: "notifications", senders: [{ name: "GitHub", email: "n@github.example" }] });

  it("folds a grouped sender's conversations into one item at its newest", () => {
    const rows = [row("1"), gh("2"), row("3"), gh("4"), gh("5")];
    const out = foldGroupedSenders(rows, { senders: ["n@github.example"], domains: [] });
    expect(
      out.map((f) => (f.kind === "row" ? f.row.threadId : `group:${f.group.rows.length}`)),
    ).toEqual(["1", "group:3", "3"]);
  });

  it("groups a whole domain, and a group of one stays a row", () => {
    const rows = [gh("1"), row("2", { senders: [{ name: "Ops", email: "ops@github.example" }] })];
    const byDomain = foldGroupedSenders(rows, { senders: [], domains: ["github.example"] });
    expect(byDomain).toHaveLength(1);
    expect(byDomain[0]!.kind).toBe("group");
    const one = foldGroupedSenders([gh("1"), row("2")], {
      senders: ["n@github.example"],
      domains: [],
    });
    expect(one.every((f) => f.kind === "row")).toBe(true);
  });
});

describe("Sections and Cards (AC12)", () => {
  const none = { senders: [], domains: [] };

  it("lists People, Notifications, Newsletters with unread counts, then Seen today folded", () => {
    const rows = [
      row("1", { unread: true }),
      row("2"),
      row("3", { tab: "notifications", unread: true }),
      row("4", { tab: "newsletters" }),
      row("5"),
    ];
    const items = buildSectionItems(rows, none, { seen: new Set(["5"]), open: new Set() });
    const heads = items.filter((i) => i.kind === "head");
    expect(heads.map((h) => (h.kind === "head" ? [h.section, h.unread] : null))).toEqual([
      ["people", 1],
      ["notifications", 1],
      ["newsletters", 0],
      ["seen", 0],
    ]);
    expect(items.at(-1)).toEqual({ kind: "seen", key: "seen", count: 1 });
    expect(
      sectionOf(items, "2")?.kind === "head" && (sectionOf(items, "2") as { ids: string[] }).ids,
    ).toEqual(["1", "2"]);
  });

  it("folds a section past 50 with what's left", () => {
    const rows = Array.from({ length: 355 }, (_, i) => row(String(i + 1)));
    const items = buildSectionItems(rows, none, { seen: new Set(), open: new Set() });
    expect(items.filter((i) => i.kind === "row")).toHaveLength(50);
    expect(items.at(-1)).toEqual({
      kind: "more",
      key: "more:people",
      section: "people",
      count: 305,
    });
    const open = buildSectionItems(rows, none, { seen: new Set(), open: new Set(["people"]) });
    expect(open.filter((i) => i.kind === "row")).toHaveLength(355);
  });

  it("gives each card its top three and every id Done all takes", () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(String(i + 1)));
    const [people] = buildCards(rows, none, new Set());
    expect(people!.items).toHaveLength(3);
    expect(people!.total).toBe(7);
    expect(people!.ids).toHaveLength(7);
    expect(v4NavigableIds(people!.items)).toEqual(["1", "2", "3"]);
  });
});

describe("[ ] and g p/n/v outside Tabs (L7)", () => {
  const none = { senders: [], domains: [] };
  const rows = [
    row("1"),
    row("2"),
    row("3", { tab: "notifications" }),
    row("4", { tab: "notifications" }),
    row("5", { tab: "newsletters" }),
  ];

  it("] and [ go to the next and previous section's first row, round the end", () => {
    const items = buildSectionItems(rows, none, { seen: new Set(), open: new Set() });
    expect(sectionStep(items, "2", 1)).toBe("3");
    expect(sectionStep(items, "4", 1)).toBe("5");
    expect(sectionStep(items, "5", 1)).toBe("1");
    expect(sectionStep(items, "1", -1)).toBe("5");
    expect(sectionStep(items, null, 1)).toBe("1");
  });

  it("works on Cards' rows too, and finds a section by name", () => {
    const items = buildCards(rows, none, new Set()).flatMap((c) => c.items);
    expect(sectionStep(items, "1", 1)).toBe("3");
    expect(sectionFirst(items, "newsletters")).toBe("5");
    expect(sectionFirst(buildCards([row("1")], none, new Set())[0]!.items, "newsletters")).toBe(
      null,
    );
  });

  it("a plain list has no sections", () => {
    expect(sectionStep([{ kind: "row", key: "1", row: row("1"), section: null }], "1", 1)).toBe(
      null,
    );
  });
});

describe("a card's own order (L16)", () => {
  it("lists every row j/k would walk in the card, not only the three shown", () => {
    const rows = Array.from({ length: 5 }, (_, i) => row(String(i + 1)));
    const [people] = buildCards(rows, { senders: [], domains: [] }, new Set());
    expect(people!.order).toEqual(["1", "2", "3", "4", "5"]);
  });
});

describe("the who-summary (48 a)", () => {
  it("says how many conversations from how many people", () => {
    const rows = [row("1"), row("2"), row("3")];
    const s = selectionSummary(3, pickedPeople(rows));
    expect(s.who).toBe("3 conversations from 3 people");
    expect(s.most).toBeNull();
    expect(s.applies).toBe("The bar's actions apply to all three.");
  });

  it("names the three who sent most once there are many people (the 200 case)", () => {
    const from = (name: string, n: number) =>
      Array.from({ length: n }, (_, i) =>
        row(`${name}${i}`, { senders: [{ name, email: `${name}@x.example` }] }),
      );
    const rows = [
      ...from("GitHub", 48),
      ...from("Stripe", 31),
      ...from("Linear", 22),
      ...Array.from({ length: 58 }, (_, i) => row(`p${i}`)),
    ];
    const s = selectionSummary(200, pickedPeople(rows));
    expect(s.who).toBe("200 conversations from 61 people");
    expect(s.most).toBe("Most from GitHub (48), Stripe (31) and Linear (22).");
    expect(s.applies).toBe("The bar's actions apply to all 200.");
  });
});

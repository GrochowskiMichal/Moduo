// MV4-9: what the places say, without a DOM (specs/mail-v4.md §12).

import { describe, expect, it } from "@rstest/core";
import { renderHook } from "@testing-library/react";

import type { MailAccount, MailMailbox, MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { leafName, useFolderMenu } from "./folder-menu";
import { moveChoices, moveTitle } from "./move-dialog-v4";
import {
  backfillLines,
  followUpText,
  PLACE_EMPTY,
  seenFlag,
  v4PlaceKey,
  v4PlaceTitle,
} from "./places-model";
import { cadenceOf, subscriptionLine } from "./subscriptions-v4";

const NOW = new Date(2025, 10, 25, 15, 0).getTime();
const DAY = 86_400_000;
const box = (id: string, role: MailMailbox["role"], path = id): MailMailbox => ({
  id,
  accountId: "a",
  name: path.split("/").at(-1) ?? path,
  path,
  role,
  unread: 0,
  total: 0,
});
const account = (patch: Partial<MailAccount>) =>
  ({ id: "a", displayName: "Northwind Studio", syncState: "idle", ...patch }) as MailAccount;

describe("places", () => {
  it("names each place, Deleted never Trash, and a folder by its name", () => {
    const boxes = { a: [box("a:archive", "archive"), box("a:f", "custom", "Invoices")] };
    expect(v4PlaceKey({ kind: "unified", role: "trash" })).toBe("trash");
    expect(v4PlaceTitle("trash", "Trash")).toBe("Deleted");
    expect(v4PlaceKey({ kind: "mailbox", mailboxId: "a:archive" }, boxes)).toBe("archive");
    expect(v4PlaceKey({ kind: "mailbox", mailboxId: "a:f" }, boxes)).toBe("folder");
    expect(v4PlaceTitle("folder", "Invoices")).toBe("Invoices");
    expect(v4PlaceKey({ kind: "unified", role: "inbox" })).toBeNull();
    expect(v4PlaceKey({ kind: "recent" })).toBe("recent");
  });

  it("says a follow-up's due day once due, else when it reminds", () => {
    expect(followUpText(NOW - DAY, NOW)).toEqual({ text: "No reply, due yesterday", hot: true });
    expect(followUpText(NOW + 2 * DAY, NOW)).toEqual({ text: "Remind Thu", hot: false });
  });

  it("says where a conversation went, or nothing when the engine doesn't say", () => {
    const row = (patch: Partial<MailThreadRow>) =>
      ({ snoozedUntilMs: null, setAsideAtMs: null, ...patch }) as MailThreadRow;
    expect(seenFlag(row({ mailboxRole: "trash" }))?.text).toBe("In Deleted");
    expect(seenFlag(row({ mailboxRole: "archive" }))?.text).toBe("In Archive");
    expect(seenFlag(row({ snoozedUntilMs: NOW }))?.text).toBe("In Snoozed");
    expect(seenFlag(row({}))).toBeNull();
  });

  it("gives every place an empty line with no middle dot, thread or this Mac", () => {
    for (const e of Object.values(PLACE_EMPTY))
      expect(`${e.title} ${e.line}`).not.toMatch(/·|thread|this Mac/i);
  });
});

describe("the end of Archive (AC60)", () => {
  it("reads the floor from the depth when the engine has none; nothing with everything here", () => {
    const lines = backfillLines(account({ historyDepth: "twelveMonths" }), NOW);
    expect(lines).toEqual({
      missing: "Mail before Nov 2024 isn't on this computer",
      progress: null,
      bringing: null,
    });
    expect(backfillLines(account({ historyDepth: "everything" }), NOW)).toBeNull();
    // With two accounts' ends in one Archive, each names its account.
    expect(backfillLines(account({ historyDepth: "twelveMonths" }), NOW, true)?.missing).toBe(
      "Northwind Studio's mail before Nov 2024 isn't on this computer",
    );
  });

  it("says how far history has come while it comes in", () => {
    const floor = new Date(2023, 8, 1).getTime();
    const lines = backfillLines(
      account({
        historyFloorMs: floor,
        syncState: "backfilling",
        backfillCounts: { done: 4120, total: 9800, fromMs: new Date(2021, 0, 1).getTime() },
      }),
      NOW,
    );
    expect(lines?.missing).toBe("Mail before Sep 2023 isn't on this computer");
    expect(lines?.bringing).toBe("Bringing in 2021–2023: 4,120 of 9,800");
    expect(lines?.progress).toBeCloseTo(0.42, 2);
    // Without counts it still says so, without numbers.
    expect(
      backfillLines(account({ historyFloorMs: floor, syncState: "backfilling" }), NOW)?.bringing,
    ).toBe("Bringing in older mail");
  });
});

describe("Move (AC59)", () => {
  const boxes = [
    box("a:inbox", "inbox", "Inbox"),
    box("a:sent", "sent", "Sent"),
    box("a:f1", "custom", "Invoices"),
    box("a:f2", "custom", "Invoices/2026"),
  ];
  it("filters as you type and offers a new folder only when none is called that", () => {
    const labels = (q: string, create = true) =>
      moveChoices(boxes, q, create).map((c) => (c.kind === "new" ? `+${c.name}` : c.box.path));
    expect(labels("")).toEqual(["Inbox", "Invoices", "Invoices/2026"]);
    expect(labels("inv")).toEqual(["Invoices", "Invoices/2026", "+inv"]);
    expect(labels("invoices")).toEqual(["Invoices", "Invoices/2026"]);
    expect(labels("inv", false)).toEqual(["Invoices", "Invoices/2026"]);
    expect(moveTitle(1)).toBe("Move 1 conversation");
    expect(moveTitle(3)).toBe("Move 3 conversations");
  });
});

describe("Subscriptions", () => {
  it("reads how often a sender writes from the gaps", () => {
    expect(cadenceOf([0, DAY, 2 * DAY])).toBe("Daily");
    expect(cadenceOf([0, 7 * DAY, 14 * DAY])).toBe("Weekly");
    expect(cadenceOf([0])).toBe("Once so far");
    expect(subscriptionLine({ cadence: "Weekly", opened: 2, of: 10 })).toBe(
      "Weekly, opened 2 of 10",
    );
  });
});

describe("a folder's rename", () => {
  it("names the folder by the last part of the path, and nothing when that part is empty", () => {
    expect(leafName("Invoices / 2027")).toBe("2027");
    expect(leafName("  Receipts ")).toBe("Receipts");
    expect(leafName("Invoices/")).toBe("");
  });

  it("refuses a name whose last part is empty", () => {
    const renamed: string[] = [];
    const { result } = renderHook(() =>
      useFolderMenu({ onRenameFolder: (id, name) => renamed.push(`${id} ${name}`) }, "Northwind"),
    );
    const rename = result.current.rowProps(box("a:f2", "custom", "Invoices/2026")).onRename;
    rename?.("Invoices/");
    rename?.("Invoices / 2027");
    expect(renamed).toEqual(["a:f2 2027"]);
  });
});

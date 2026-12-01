// MV4-8: what search says and how long results group (specs/mail-v4.md §10;
// #search, 2a:search-loading, 2a:search-offline, 2a:search-long).

import { describe, expect, it } from "@rstest/core";

import type { MailAccount, MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { parseV4Query, type V4QueryContext } from "../search/v4-query";
import { V4_NOW_MS } from "../testing/v4-fixture";
import type { V4Item } from "./list-model";
import {
  longLine,
  noResultsAlternatives,
  offlineSearchLine,
  resultsLine,
  streamingLine,
  withMonthHeads,
} from "./search-model";

const row = (id: string, y: number, m: number, d: number): V4Item => ({
  kind: "row",
  key: id,
  section: null,
  row: { threadId: id, lastDateMs: new Date(y, m, d).getTime() } as MailThreadRow,
});
const account = (displayName: string, historyDepth?: string) =>
  ({ id: displayName, displayName, address: "", historyDepth }) as MailAccount;

describe("search lines", () => {
  it("counts results, streams, and says when there are many", () => {
    expect(resultsLine(4, null)).toBe("4 results from all accounts on this computer");
    expect(resultsLine(1, "Home")).toBe("1 result from Home on this computer");
    expect(streamingLine(2)).toBe("Searching… 2 so far");
    expect(streamingLine(0)).toBe("Searching…");
    expect(longLine(2000, false)).toBe("2,000 results, newest first");
    expect(longLine(2000, true)).toBe("More than 2,000 results, newest first");
  });

  it("offline: names each account keeping only part of its history", () => {
    expect(offlineSearchLine([account("Northwind Studio"), account("Home", "threeMonths")])).toBe(
      "Offline. Searching what's on this computer. Mail older than 90 days on Home isn't here yet.",
    );
    expect(offlineSearchLine([account("Home", "everything")])).toBe(
      "Offline. Searching what's on this computer.",
    );
  });
});

describe("withMonthHeads", () => {
  it("heads each month, newest first, with how many it holds", () => {
    const items = [
      row("a", 2025, 10, 20),
      row("b", 2025, 10, 3),
      row("c", 2025, 9, 30),
      row("d", 2025, 8, 1),
    ];
    const out = withMonthHeads(items);
    expect(out.map((it) => (it.kind === "month" ? `${it.label} ${it.count}` : it.key))).toEqual([
      "November 2025 2",
      "a",
      "b",
      "October 2025 1",
      "c",
      "September 2025 1",
      "d",
    ]);
  });
});

describe("history words (S15)", () => {
  it("names a 2-year history", () => {
    expect(offlineSearchLine([account("Home", "twoYears")])).toBe(
      "Offline. Searching what's on this computer. Mail older than 2 years on Home isn't here yet.",
    );
  });
});

describe("no results: only broader searches (D12)", () => {
  const ctx: V4QueryContext = {
    nowMs: V4_NOW_MS,
    weekStartsOn: 1,
    dateOrder: "day_month",
    mailboxes: [],
    caps: { fileKinds: true, larger: true, setAside: true },
  };
  const alts = (text: string) => noResultsAlternatives(text, parseV4Query(text, ctx), ctx);

  it("never narrows: no date or file filter added", () => {
    const out = alts("harbor crops");
    expect(out).toEqual(["harbour crops", "crops", "harbor"]);
    for (const q of out) {
      expect(q).not.toContain("last month");
      expect(q).not.toContain("has:");
    }
  });

  it("drops the place, the date and the file filter", () => {
    expect(alts("crops in:sent last month has:pdf")).toEqual([
      "crops last month has:pdf",
      "crops in:sent has:pdf",
      "crops in:sent last month",
    ]);
  });

  it("a single word with nothing to drop offers nothing", () => {
    expect(alts("crops")).toEqual([]);
  });
});

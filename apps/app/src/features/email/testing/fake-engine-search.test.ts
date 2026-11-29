// MV4-8: search on the fixture engine (specs/mail-v4.md §10): the frame's four PDFs from
// Ana last month, the v4 file and place filters, results streaming newest first, the
// 2,000-result world by month and the Files filter's 86 files.

import { describe, expect, it } from "@rstest/core";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { emptyMailQuery } from "../search/query";
import { parseV4Query, type V4QueryContext } from "../search/v4-query";
import { collectAttachments } from "../views/attachments-model";
import { createFakeMailEngine, type MailFixtureScenario } from "./fake-engine";
import { V4_NOW_MS } from "./v4-fixture";

const ctx: V4QueryContext = {
  nowMs: V4_NOW_MS,
  weekStartsOn: 1,
  dateOrder: "day_month",
  caps: { fileKinds: true, larger: true, setAside: true },
};
const engineFor = (...extra: string[]) =>
  createFakeMailEngine({
    scenario: ["v4", ...extra] as MailFixtureScenario[],
    now: () => V4_NOW_MS,
  });

function stream(
  engine: ReturnType<typeof engineFor>,
  text: string,
  limit = 2001,
): Promise<{ rows: MailThreadRow[]; done: boolean }> {
  return new Promise((resolve) => {
    engine.searchStream!({ query: parseV4Query(text, ctx).query, limit }, (rows, done) =>
      resolve({ rows, done }),
    );
  });
}

describe("fixture search (v4)", () => {
  it("finds the frame's four: Ana's PDFs last month, newest first", async () => {
    const { rows, done } = await stream(engineFor(), "from:ana has:pdf last month");
    expect(done).toBe(true);
    expect(rows.map((r) => r.subject)).toEqual([
      "Contract for phase 2",
      "Terminal screen specs",
      "Spring campaign brief",
      "Invoice Fjordline phase 1",
    ]);
  });

  it("filters by file kind, size and place", async () => {
    const engine = engineFor("searchFiles");
    expect((await stream(engine, "has:image")).rows.map((r) => r.threadId)).toEqual([
      "v4:file-photo",
    ]);
    expect((await stream(engine, "larger:4mb")).rows.map((r) => r.threadId)).toEqual([
      "v4:file-photo",
    ]);
    expect((await stream(engine, "larger:5mb")).rows).toEqual([]);
    const snoozed = (await stream(engine, "invoice in:snoozed")).rows;
    expect(snoozed.map((r) => r.threadId)).toEqual(["v4:s1"]);
  });

  it("stops at two while it searches (searchLoading)", async () => {
    const { rows, done } = await stream(engineFor("searchLoading"), "from:ana has:pdf last month");
    expect(rows).toHaveLength(2);
    expect(done).toBe(false);
  });

  it("holds 2,000 invoices, this month 41, then 188 and 176 (searchLong)", async () => {
    const { rows } = await stream(engineFor("searchLong"), "invoice");
    expect(rows).toHaveLength(2000);
    const month = (ms: number) => {
      const d = new Date(ms);
      return `${d.getFullYear()}-${d.getMonth()}`;
    };
    const counts = new Map<string, number>();
    for (const r of rows)
      counts.set(month(r.lastDateMs), (counts.get(month(r.lastDateMs)) ?? 0) + 1);
    expect([...counts.values()].slice(0, 3)).toEqual([41, 188, 176]);
  });

  it("lists 86 files under the Files filter (searchFiles)", async () => {
    const engine = engineFor("searchFiles");
    const found = await engine.search({
      query: { ...emptyMailQuery(), hasAttachment: true },
      limit: 500,
    });
    const threads = await Promise.all(found.map((r) => engine.getThread(r.threadId)));
    const files = collectAttachments(
      threads.flatMap((t) =>
        t ? t.messages.map((m) => ({ ...m, threadId: t.row.threadId })) : [],
      ),
    );
    expect(files).toHaveLength(86);
  });

  it("leaves the random mailbox without the v4 search", () => {
    const engine = createFakeMailEngine({ now: () => V4_NOW_MS });
    expect(engine.searchStream).toBeUndefined();
    expect(engine.searchFilters).toBeUndefined();
  });
});

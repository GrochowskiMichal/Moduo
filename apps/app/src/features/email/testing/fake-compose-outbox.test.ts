// MV4-7: the fixture compose port's Outbox (specs/mail-v4.md §6): the v4 world's
// scheduled sends, the failed one, sending what's due when read, and Undo before then.

import { describe, expect, it } from "@rstest/core";

import { createFakeCompose } from "./fake-compose";
import { V4_NOW_MS } from "./v4-fixture";

const HOUR = 3_600_000;

describe("fixture compose: the v4 Outbox (MV4-7)", () => {
  it("outbox: Ana on Monday 9:00 and Marco tomorrow 9:00, scheduled", async () => {
    const port = createFakeCompose({ now: () => V4_NOW_MS, scenario: ["v4", "outbox"] });
    const out = await port.listOutbox();
    expect(out.map((o) => o.state)).toEqual(["scheduled", "scheduled"]);
    const times = out.map((o) => new Date(o.scheduledForMs!));
    expect(times.map((d) => [d.getDay(), d.getHours()])).toEqual([
      [1, 9],
      [3, 9],
    ]);
    // Their drafts are queued: not in Drafts, but readable for the reader.
    expect(await port.listDrafts()).toHaveLength(1); // Set aside's saved reply to Sam
    expect((await port.getDraft(out[0]!.draftId!))?.doc.to[0]).toContain("Ana Ruiz");
  });

  it("outboxFailed: Marco's failed at 9:00 waits in Drafts with its reason and time", async () => {
    const port = createFakeCompose({ now: () => V4_NOW_MS, scenario: ["v4", "outboxFailed"] });
    const failed = (await port.listDrafts()).filter((d) => d.doc.lastError);
    expect(failed).toHaveLength(1);
    expect(new Date(failed[0]!.doc.scheduledForMs!).getHours()).toBe(9);
    expect(await port.listOutbox()).toHaveLength(1);
  });

  it("quit holds only Marco's, due within a day; v4 alone has an empty Outbox", async () => {
    const quit = createFakeCompose({ now: () => V4_NOW_MS, scenario: ["v4", "quit"] });
    const [only, ...rest] = await quit.listOutbox();
    expect(rest).toHaveLength(0);
    expect(only!.scheduledForMs! - V4_NOW_MS).toBeLessThan(24 * HOUR);
    const empty = createFakeCompose({ now: () => V4_NOW_MS, scenario: ["v4"] });
    expect(await empty.listOutbox()).toEqual([]);
  });

  it("offline: the reply waits for a connection and can still be undone", async () => {
    const port = createFakeCompose({ now: () => V4_NOW_MS, scenario: ["v4", "offline"] });
    expect(port.online).toBe(false);
    const [waiting] = await port.listOutbox();
    expect(waiting!.state).toBe("pending");
    expect(waiting!.notBeforeMs).toBeLessThan(V4_NOW_MS);
    expect((await port.undoSend(waiting!.id)).draftId).toBe(waiting!.draftId);
  });

  it("the v4 world sends what's due when read; a scheduled send keeps its time", async () => {
    let now = V4_NOW_MS;
    const port = createFakeCompose({ now: () => now, scenario: ["v4", "outbox"] });
    const [first] = await port.listOutbox();
    // Before its time Undo hands the draft back; Send later again keeps the new time.
    const { draftId } = await port.undoSend(first!.id);
    expect(draftId).toBe(first!.draftId);
    const handle = await port.scheduleSend!({ draftId: draftId!, sendAtMs: now + HOUR });
    const again = (await port.listOutbox()).find((o) => o.id === handle.outboxId);
    expect(again?.scheduledForMs).toBe(now + HOUR);
    now += 2 * HOUR;
    const left = await port.listOutbox();
    expect(left.some((o) => o.id === handle.outboxId)).toBe(false);
    expect(port.sent.some((d) => d.id === draftId)).toBe(true);
  });
});

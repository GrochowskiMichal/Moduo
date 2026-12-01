// Calendar sync infers deletions only from what it actually enumerated (the Macro
// change-feed model, macro-calendar-change-feed). Before: the sync diffed every
// loaded event of the account (−12/+24 months) against a −30/+120-day fetch, so an
// event outside the fetch (a booking moved past +120 days) or one the mapper
// couldn't read was tombstoned, and calendar_events_booking_follow emailed the
// booking's guests a cancellation.
//
// Now a provider answers either a full snapshot (deletions inferred only inside
// the range each scope enumerated) or a change feed (deletions only as the
// provider reports them), and the sync stores the provider's cursor after the mirror.
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, renderHook } from "@testing-library/react";

import type { ModuoRuntime } from "../../../lib/runtime.types";
import type { CalendarAccountModel, CalendarEventModel } from "../events";
import { useCalendarSync } from "./use-calendar-sync";

const NOW = new Date("2026-12-01T09:00:00.000Z");
const DAY = 86_400_000;
const CAL = "google:robin.hale@gmail.com:work";

function iso(days: number, hours = 0): string {
  return new Date(NOW.getTime() + days * DAY + hours * 3_600_000).toISOString();
}

const account: CalendarAccountModel = {
  id: "work",
  workspaceId: "w1",
  ownerId: "u1",
  provider: "google",
  externalId: CAL,
  displayLabel: "Work",
  isDefaultTarget: false,
  color: null,
  lastSyncAt: "2026-11-30T09:00:00.000Z",
  status: "ok",
  syncToken: null,
  providerCursor: null,
  deletedAt: null,
};

/** A mirrored event of this account (the loaded −12/+24-month window). */
function mirrored(
  externalEventId: string,
  days: number,
  extra: Partial<CalendarEventModel> = {},
): CalendarEventModel {
  return {
    id: `row-${externalEventId}`,
    sourceAccountId: "work",
    externalEventId,
    calendarId: CAL,
    startsAt: iso(days),
    endsAt: iso(days, 1),
    ...extra,
  } as unknown as CalendarEventModel;
}

/** A Google event as the provider sends it. */
function google(id: string, days: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    summary: id,
    status: "confirmed",
    start: { dateTime: iso(days) },
    end: { dateTime: iso(days, 1) },
    calendarId: CAL,
    ...extra,
  };
}

function fakeRuntime(answer: unknown, opts: { cursorFails?: boolean } = {}) {
  const calls: string[] = [];
  const fetchExternalEvents = rs.fn(async (_input: { cursor?: string | null }) => answer);
  const mirrorEvents = rs.fn(
    async (_input: { events: unknown[]; deletedExternalIds: string[] }) => {
      calls.push("mirror");
      return { upserted: 1, removed: 0 };
    },
  );
  const setAccountCursor = rs.fn(async (_input: { accountId: string; cursor: string | null }) => {
    calls.push("cursor");
    if (opts.cursorFails) throw new Error("PGRST202");
  });
  const upsertAccount = rs.fn(async (_input: { status?: string | null }) => ({}));
  const mirrorRemovals = rs.fn(
    async (_input: { accountId: string; removals: { calendarId: string; id: string }[] }) => {
      calls.push("removals");
    },
  );
  const runtime = {
    calendar: {
      fetchExternalEvents,
      mirrorEvents,
      upsertAccount,
      setAccountCursor,
      mirrorRemovals,
    },
  } as unknown as ModuoRuntime;
  return {
    runtime,
    fetchExternalEvents,
    mirrorEvents,
    setAccountCursor,
    upsertAccount,
    mirrorRemovals,
    calls,
  };
}

async function runSync(
  runtime: ModuoRuntime,
  events: CalendarEventModel[],
  acc: CalendarAccountModel = account,
) {
  renderHook(() =>
    useCalendarSync({
      runtime,
      workspaceId: "w1",
      accounts: [acc],
      events,
      enabled: true,
      onSynced: () => {},
    }),
  );
  await act(async () => {
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
  });
}

function deletedOf(mirrorEvents: { mock: { calls: [{ deletedExternalIds: string[] }][] } }) {
  return mirrorEvents.mock.calls.flatMap(([input]) => input.deletedExternalIds ?? []).sort();
}

beforeEach(() => {
  rs.useFakeTimers();
  rs.setSystemTime(NOW);
  rs.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rs.useRealTimers();
  rs.restoreAllMocks();
});

describe("a full snapshot infers deletions only inside the range it enumerated", () => {
  it("keeps a booking outside the fetched window and tombstones one gone inside it", async () => {
    // The old answer shape: a bare list for the sync window (−30/+120 days).
    const { runtime, mirrorEvents } = fakeRuntime([google("still-here", 2)]);
    await runSync(runtime, [
      mirrored("still-here", 2),
      mirrored("deleted-in-window", 5),
      // A booked meeting moved past +120 days: not in this fetch, not deleted.
      mirrored("booking-moved-out", 200),
      // History before −30 days.
      mirrored("last-spring", -150),
    ]);
    expect(deletedOf(mirrorEvents)).toEqual(["deleted-in-window"]);
  });

  it("never tombstones an event the provider sent but the mapper couldn't read", async () => {
    const { runtime, mirrorEvents } = fakeRuntime([
      google("ok", 1),
      // No times the mapper can read (Graph's non-UTC naive value, a broken payload).
      { id: "unreadable", status: "confirmed", start: {}, end: {}, calendarId: CAL },
    ]);
    await runSync(runtime, [mirrored("ok", 1), mirrored("unreadable", 3)]);
    expect(deletedOf(mirrorEvents)).toEqual([]);
  });

  it("bounds each scope to its own calendar and range", async () => {
    const other = "google:robin.hale@gmail.com:family";
    const { runtime, mirrorEvents } = fakeRuntime({
      events: [google("kept", 1)],
      removed: [],
      scopes: [{ calendarId: CAL, timeMin: iso(-30), timeMax: iso(150) }],
      cursor: "cursor-2",
    });
    await runSync(runtime, [
      mirrored("kept", 1),
      mirrored("gone", 10),
      mirrored("beyond-scope", 160),
      // Another calendar of the same login that this answer didn't enumerate.
      mirrored("family-dinner", 4, { calendarId: other }),
    ]);
    expect(deletedOf(mirrorEvents)).toEqual(["gone"]);
  });
});

describe("a change feed tombstones only what the provider reports gone", () => {
  it("sends the stored cursor, applies cancellations, and stores the next cursor after the mirror", async () => {
    const { runtime, fetchExternalEvents, mirrorEvents, setAccountCursor, calls } = fakeRuntime({
      events: [google("moved-far", 300)],
      removed: [
        { calendarId: CAL, id: "cancelled-one" },
        { calendarId: CAL, id: "cancelled-series" },
      ],
      scopes: [],
      cursor: "cursor-2",
    });
    await runSync(
      runtime,
      [
        mirrored("untouched", 3),
        mirrored("moved-far", 4),
        mirrored("cancelled-one", 6),
        mirrored("cancelled-series_20261210T090000Z", 9, { externalSeriesId: "cancelled-series" }),
        mirrored("cancelled-series_20261217T090000Z", 16, { externalSeriesId: "cancelled-series" }),
      ],
      { ...account, providerCursor: "cursor-1" },
    );
    expect(fetchExternalEvents.mock.calls[0][0].cursor).toBe("cursor-1");
    expect(deletedOf(mirrorEvents)).toEqual([
      "cancelled-one",
      "cancelled-series_20261210T090000Z",
      "cancelled-series_20261217T090000Z",
    ]);
    const mirroredIds = mirrorEvents.mock.calls.flatMap(([input]) =>
      (input.events as { externalEventId: string }[]).map((e) => e.externalEventId),
    );
    expect(mirroredIds).toEqual(["moved-far"]);
    expect(setAccountCursor.mock.calls[0][0]).toMatchObject({
      accountId: "work",
      cursor: "cursor-2",
    });
    expect(calls).toEqual(["mirror", "cursor"]);
  });

  it("never tombstones an event the feed both cancels and still sends (moved between calendars)", async () => {
    const { runtime, mirrorEvents } = fakeRuntime({
      events: [google("hopped", 2, { calendarId: "google:robin.hale@gmail.com:family" })],
      removed: [{ calendarId: CAL, id: "hopped" }],
      scopes: [],
      cursor: "cursor-2",
    });
    await runSync(runtime, [mirrored("hopped", 2)], { ...account, providerCursor: "cursor-1" });
    expect(deletedOf(mirrorEvents)).toEqual([]);
  });

  it("never tombstones the copy on another calendar when Google cancels the same id on one", async () => {
    const family = "google:robin.hale@gmail.com:family";
    const { runtime, mirrorEvents } = fakeRuntime({
      events: [],
      removed: [
        { calendarId: family, id: "shared-meeting" },
        { calendarId: family, id: "shared-series" },
      ],
      scopes: [],
      cursor: "cursor-2",
    });
    await runSync(
      runtime,
      [
        mirrored("shared-meeting", 2),
        mirrored("shared-series_20261210T090000Z", 9, { externalSeriesId: "shared-series" }),
      ],
      { ...account, providerCursor: "cursor-1" },
    );
    expect(deletedOf(mirrorEvents)).toEqual([]);
  });

  it("sends a removal it hasn't loaded with its calendar, never by bare id, before the cursor", async () => {
    const family = "google:robin.hale@gmail.com:family";
    const { runtime, mirrorEvents, mirrorRemovals, calls } = fakeRuntime({
      events: [],
      // The same id on two calendars of the login; neither copy is loaded (past +24 months).
      removed: [{ calendarId: family, id: "far-shared" }],
      scopes: [],
      cursor: "cursor-2",
    });
    await runSync(runtime, [], { ...account, providerCursor: "cursor-1" });
    expect(deletedOf(mirrorEvents)).toEqual([]);
    expect(mirrorRemovals.mock.calls[0][0]).toMatchObject({
      accountId: "work",
      removals: [{ calendarId: family, id: "far-shared" }],
    });
    expect(calls).toEqual(["mirror", "removals", "cursor"]);
  });

  it("keeps the old cursor when the removals can't be written", async () => {
    const { runtime, mirrorRemovals, setAccountCursor } = fakeRuntime({
      events: [],
      removed: [{ calendarId: CAL, id: "far" }],
      scopes: [],
      cursor: "cursor-2",
    });
    mirrorRemovals.mockImplementation(async () => {
      throw new Error("PGRST202");
    });
    await runSync(runtime, [], { ...account, providerCursor: "cursor-1" });
    expect(setAccountCursor.mock.calls).toEqual([]);
  });

  it("infers a changed series' deletions only among its own instances in the range it re-read", async () => {
    const { runtime, mirrorEvents } = fakeRuntime({
      events: [google("standup_20261203T090000Z", 2, { recurringEventId: "standup" })],
      removed: [],
      scopes: [{ calendarId: CAL, seriesId: "standup", timeMin: iso(-30), timeMax: iso(150) }],
      cursor: "cursor-2",
    });
    await runSync(
      runtime,
      [
        mirrored("standup_20261203T090000Z", 2, { externalSeriesId: "standup" }),
        mirrored("standup_20261204T090000Z", 3, { externalSeriesId: "standup" }),
        mirrored("standup_20270601T090000Z", 182, { externalSeriesId: "standup" }),
        mirrored("lunch", 3),
      ],
      { ...account, providerCursor: "cursor-1" },
    );
    expect(deletedOf(mirrorEvents)).toEqual(["standup_20261204T090000Z"]);
  });

  it("keeps syncing when the cursor can't be stored (a database without the column)", async () => {
    const { runtime, upsertAccount } = fakeRuntime(
      { events: [], removed: [], scopes: [], cursor: "cursor-2" },
      { cursorFails: true },
    );
    await runSync(runtime, [], { ...account, providerCursor: "cursor-1" });
    expect(upsertAccount.mock.calls.at(-1)?.[0]).toMatchObject({ status: "ok" });
  });
});

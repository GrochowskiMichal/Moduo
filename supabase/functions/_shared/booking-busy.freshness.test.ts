// Booking refuses to offer times from a calendar mirror it can't vouch for
// (the Macro way: calendar_scheduling's sync health). A calendar that counts
// toward the host's busy time is current when it synced within the window, or
// a live provider read covered it; a failing one is still served inside the
// window; past it, or never synced, or its sign-in revoked, booking refuses.

import { describe, expect, it } from "@rstest/core";

import {
  type CalendarAccountHealth,
  CalendarRefusedError,
  calendarUse,
  checkHostCalendars,
  hostCalendarGate,
  STALE_AVAILABILITY_WINDOW_MS,
} from "./booking-busy.ts";

const NOW = new Date("2030-03-05T12:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

function account(over: Partial<CalendarAccountHealth> = {}): CalendarAccountHealth {
  return {
    id: "acct-1",
    provider: "microsoft",
    external_id: "microsoft:host@example.com",
    status: "ok",
    last_sync_at: minutesAgo(5),
    ...over,
  };
}

describe("calendarUse · one calendar", () => {
  it("is 45 minutes, as Macro measured", () => {
    expect(STALE_AVAILABILITY_WINDOW_MS).toBe(45 * 60_000);
  });

  it("is current when it synced a few minutes ago", () => {
    expect(calendarUse(account(), NOW)).toEqual({ kind: "current" });
  });

  it("refuses an Outlook mirror two days old even though its last sync said ok", () => {
    expect(calendarUse(account({ last_sync_at: minutesAgo(2 * 24 * 60) }), NOW)).toEqual({
      kind: "refused",
      reason: "stale",
    });
  });

  it("refuses an ok mirror one minute past the window", () => {
    expect(calendarUse(account({ last_sync_at: minutesAgo(46) }), NOW)).toEqual({
      kind: "refused",
      reason: "stale",
    });
  });

  it("serves a failing calendar inside the window, saying how stale it is", () => {
    expect(calendarUse(account({ status: "error", last_sync_at: minutesAgo(30) }), NOW)).toEqual({
      kind: "within_window",
      staleForMs: 30 * 60_000,
    });
    expect(calendarUse(account({ status: "error", last_sync_at: minutesAgo(45) }), NOW)).toEqual({
      kind: "within_window",
      staleForMs: 45 * 60_000,
    });
  });

  it("refuses a failing calendar past the window", () => {
    expect(calendarUse(account({ status: "error", last_sync_at: minutesAgo(46) }), NOW)).toEqual({
      kind: "refused",
      reason: "stale",
    });
  });

  it("refuses a calendar that never finished a sync", () => {
    expect(calendarUse(account({ last_sync_at: null }), NOW)).toEqual({
      kind: "refused",
      reason: "not_synced",
    });
    expect(calendarUse(account({ last_sync_at: "not a time" }), NOW)).toEqual({
      kind: "refused",
      reason: "not_synced",
    });
  });

  it("refuses a revoked sign-in however fresh its mirror", () => {
    expect(calendarUse(account({ status: "reauth", last_sync_at: minutesAgo(1) }), NOW)).toEqual({
      kind: "refused",
      reason: "reauth_required",
    });
  });

  it("reads a sync stamped a little in the future (clock skew) as current", () => {
    expect(calendarUse(account({ last_sync_at: minutesAgo(-2) }), NOW)).toEqual({ kind: "current" });
  });

  it("counts a calendar a live provider read covered as current, whatever its mirror", () => {
    expect(calendarUse(account({ status: "error", last_sync_at: null }), NOW, true)).toEqual({
      kind: "current",
    });
  });
});

describe("checkHostCalendars · the host's counted calendars", () => {
  it("ignores a stale calendar the link doesn't count as busy", () => {
    const stale = account({ id: "ics-1", provider: "ics", last_sync_at: minutesAgo(3000) });
    expect(checkHostCalendars([stale, account()], ["acct-1", "moduo"], NOW, new Set())).toEqual({
      served: "current",
    });
  });

  it("throws the refusal when any counted calendar is stale", () => {
    const stale = account({ id: "ics-1", provider: "ics", last_sync_at: minutesAgo(3000) });
    let caught: unknown = null;
    try {
      checkHostCalendars([account(), stale], ["acct-1", "ics-1"], NOW, new Set());
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(CalendarRefusedError);
    expect((caught as CalendarRefusedError).reason).toBe("stale");
    expect((caught as CalendarRefusedError).accountId).toBe("ics-1");
  });

  it("says within_window when a counted calendar is failing inside the window", () => {
    const failing = account({ status: "error", last_sync_at: minutesAgo(20) });
    expect(checkHostCalendars([failing], ["acct-1"], NOW, new Set())).toEqual({
      served: "within_window",
    });
  });

  it("lets a live-covered Google calendar through on a stale mirror", () => {
    const google = account({
      id: "g-1",
      provider: "google",
      external_id: "google:host@example.com:host@example.com",
      last_sync_at: minutesAgo(3000),
    });
    expect(checkHostCalendars([google], ["g-1"], NOW, new Set(["g-1"]))).toEqual({
      served: "current",
    });
  });

  it("serves a host with no counted calendar account (Moduo events only)", () => {
    expect(checkHostCalendars([], ["moduo", "tasks"], NOW, new Set())).toEqual({ served: "current" });
  });
});

describe("hostCalendarGate · the reads behind the gate", () => {
  const stalePrimary = account({
    id: "g-1",
    provider: "google",
    external_id: "google:host@example.com:host@example.com",
    last_sync_at: minutesAgo(3000),
  });
  const staleOutlook = account({ id: "m-1", provider: "microsoft", external_id: "outlook:host@example.com", last_sync_at: minutesAgo(3000) });
  const read = (data: unknown, error: { message: string } | null = null) => () =>
    Promise.resolve({ data, error });
  const busy = [{ start: "2030-03-05T13:00:00Z", end: "2030-03-05T14:00:00Z" }];
  const ids = new Set(["g-1", "m-1"]);

  it("serves stale calendars a live read covered, and returns the live blocks", async () => {
    const live = () => Promise.resolve({ covered: new Set(["g-1", "m-1"]), busy });
    expect(await hostCalendarGate(read([stalePrimary, staleOutlook]), ids, live, NOW)).toEqual(busy);
  });

  it("hands the live read the accounts it read", async () => {
    let seen: unknown[] = [];
    const live = (accounts: readonly CalendarAccountHealth[]) => {
      seen = [...accounts];
      return Promise.resolve({ covered: new Set(["g-1", "m-1"]), busy: [] });
    };
    await hostCalendarGate(read([stalePrimary, staleOutlook]), ids, live, NOW);
    expect(seen).toEqual([stalePrimary, staleOutlook]);
  });

  it("refuses a stale calendar the live read didn't cover (provider down, token revoked)", async () => {
    const live = () => Promise.resolve({ covered: new Set(["g-1"]), busy });
    const err = await hostCalendarGate(read([stalePrimary, staleOutlook]), ids, live, NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CalendarRefusedError);
    expect((err as CalendarRefusedError).accountId).toBe("m-1");
  });

  it("falls back to a fresh mirror when the live read covered nothing", async () => {
    const fresh = account({ id: "m-1", provider: "microsoft", external_id: "outlook:host@example.com", last_sync_at: minutesAgo(10) });
    const live = () => Promise.resolve({ covered: new Set<string>(), busy: [] });
    expect(await hostCalendarGate(read([fresh]), new Set(["m-1"]), live, NOW)).toEqual([]);
  });

  it("refuses a stale calendar with no live read at all", async () => {
    const err = await hostCalendarGate(read([stalePrimary]), ids, null, NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CalendarRefusedError);
  });

  it("treats a live read that threw as no read: the mirror and its window decide", async () => {
    const fresh = account({ id: "m-1", provider: "microsoft", external_id: "outlook:host@example.com", last_sync_at: minutesAgo(10) });
    const live = () => Promise.reject(new Error("boom"));
    expect(await hostCalendarGate(read([fresh]), new Set(["m-1"]), live, NOW)).toEqual([]);
    const err = await hostCalendarGate(read([stalePrimary]), ids, live, NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CalendarRefusedError);
  });

  it("throws, never serves, when the accounts can't be read", async () => {
    const err = await hostCalendarGate(read(null, { message: "boom" }), ids, null, NOW).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(CalendarRefusedError);
  });
});

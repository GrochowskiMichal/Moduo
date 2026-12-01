// The server keeps calendars synced without the app open
// (booking-live-availability): a pg_cron job calls the calendar-sync function
// every 5 minutes, which claims a batch of Google and Outlook accounts and
// reads each one's change feed (macro-calendar-change-feed), mapping and
// planning the mirror write exactly as the app's sync does, then writes
// through the same mirror ops. The cursor moves only with its write, and only
// if nobody (the app) moved it since the claim. One bad account never fails
// the batch.

import { describe, expect, it } from "@rstest/core";

import { syncWindow } from "../../../apps/app/src/features/calendar/sync.ts";
import type { FeedAnswer } from "./calendar-feed.ts";
import {
  anchorAllDay,
  type ClaimedAccount,
  planServerMirror,
  runServerSync,
  SERVER_SYNC,
  type ServerMirrorPlan,
  type ServerSyncDeps,
  serverSyncWindow,
  syncServerAccount,
} from "./calendar-server-sync.ts";

const NOW = new Date("2030-03-05T12:00:00Z");
const CAL = "google:host@example.com:host@example.com";

function claimed(over: Partial<ClaimedAccount> = {}): ClaimedAccount {
  return {
    id: "acct-1",
    workspace_id: "ws-1",
    owner_id: "user-1",
    provider: "google",
    external_id: CAL,
    provider_cursor: '{"v":1,"calendars":{}}',
    time_zone: "Europe/Warsaw",
    ...over,
  };
}

function googleEvent(id: string, start: string, end: string, over: Record<string, unknown> = {}) {
  return { id, summary: id, start: { dateTime: start }, end: { dateTime: end }, calendarId: CAL, ...over };
}

function answer(over: Partial<FeedAnswer> = {}): FeedAnswer {
  return { events: [], removed: [], scopes: [], cursor: '{"v":1,"calendars":{"x":1}}', ...over };
}

function fakeDeps(over: Partial<ServerSyncDeps> = {}) {
  const log: string[] = [];
  const writes: ServerMirrorPlan[] = [];
  const finished: { id: string; kind: string; error?: string }[] = [];
  const deps: ServerSyncDeps = {
    now: () => NOW,
    read: async () => ({ kind: "ok", answer: answer() }),
    mirrored: async () => [],
    write: async (_a, plan) => {
      log.push("write");
      writes.push(plan);
      return "written";
    },
    finish: async (account, outcome) => {
      finished.push({ id: account.id, ...outcome });
    },
    ...over,
  };
  return { deps, log, writes, finished };
}

describe("serverSyncWindow", () => {
  it("is the app's sync window, so either side's cursor serves the other", () => {
    expect(serverSyncWindow(NOW)).toEqual(syncWindow(NOW));
  });

  it("runs every 5 minutes and leaves an account the app synced in the last 4 alone", () => {
    expect(SERVER_SYNC.cron).toBe("*/5 * * * *");
    expect(SERVER_SYNC.minAgeSeconds).toBe(240);
    expect(SERVER_SYNC.leaseSeconds).toBeLessThan(300);
  });
});

describe("planServerMirror · the app's plan, on the server", () => {
  const range = serverSyncWindow(NOW);

  it("mirrors the feed's events and carries its cursor", () => {
    const plan = planServerMirror(
      "google",
      answer({ events: [googleEvent("e1", "2030-03-06T09:00:00Z", "2030-03-06T10:00:00Z")] }),
      [],
      null,
    );
    expect(plan.events.map((e) => e.externalEventId)).toEqual(["e1"]);
    expect(plan.events[0].startsAt).toBe("2030-03-06T09:00:00.000Z");
    expect(plan.cursor).toBe('{"v":1,"calendars":{"x":1}}');
  });

  it("tombstones what the provider reports gone, on its own calendar, and sends the unloaded ones as removals", () => {
    const mirrored = [
      { externalEventId: "gone", calendarId: CAL, startsAt: "2030-03-06T09:00:00Z", endsAt: "2030-03-06T10:00:00Z" },
      { externalEventId: "elsewhere", calendarId: "google:host@example.com:team", startsAt: "2030-03-06T09:00:00Z", endsAt: "2030-03-06T10:00:00Z" },
    ];
    const plan = planServerMirror(
      "google",
      answer({ removed: [{ calendarId: CAL, id: "gone" }, { calendarId: CAL, id: "elsewhere" }, { calendarId: CAL, id: "far" }] }),
      mirrored,
      null,
    );
    expect(plan.deletedExternalIds).toEqual(["gone"]);
    expect(plan.unloaded).toEqual([{ calendarId: CAL, id: "far" }]);
  });

  it("infers a deletion from absence only inside a snapshot scope", () => {
    const mirrored = [
      { externalEventId: "inside", calendarId: CAL, startsAt: "2030-03-06T09:00:00Z", endsAt: "2030-03-06T10:00:00Z" },
      { externalEventId: "outside", calendarId: CAL, startsAt: "2031-03-06T09:00:00Z", endsAt: "2031-03-06T10:00:00Z" },
    ];
    const plan = planServerMirror("google", answer({ scopes: [{ calendarId: CAL, ...range }] }), mirrored, null);
    expect(plan.deletedExternalIds).toEqual(["inside"]);
  });

  it("never tombstones an event the mapper couldn't read", () => {
    const mirrored = [
      { externalEventId: "odd", calendarId: CAL, startsAt: "2030-03-06T09:00:00Z", endsAt: "2030-03-06T10:00:00Z" },
    ];
    const plan = planServerMirror(
      "google",
      answer({ events: [{ id: "odd", calendarId: CAL, start: {}, end: {} }], scopes: [{ calendarId: CAL, ...range }] }),
      mirrored,
      null,
    );
    expect(plan.deletedExternalIds).toEqual([]);
  });

  it("maps Outlook events with the Outlook mapper", () => {
    const plan = planServerMirror(
      "microsoft",
      answer({
        events: [
          {
            id: "o1",
            subject: "Standup",
            start: { dateTime: "2030-03-06T09:00:00.0000000", timeZone: "UTC" },
            end: { dateTime: "2030-03-06T09:15:00.0000000", timeZone: "UTC" },
            calendarId: "outlook:host@example.com:cal",
          },
        ],
      }),
      [],
      null,
    );
    expect(plan.events[0]).toMatchObject({ externalEventId: "o1", title: "Standup", startsAt: "2030-03-06T09:00:00.000Z" });
  });
});

describe("planServerMirror · CalDAV, a snapshot of the window", () => {
  const range = serverSyncWindow(NOW);
  const DAV = "https://dav.example.com/calendars/robin/work/";
  const ics = (uid: string, start: string, end: string) =>
    ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//t//EN", "BEGIN:VEVENT", `UID:${uid}`, "DTSTAMP:20300101T000000Z",
      `DTSTART:${start}`, `DTEND:${end}`, "SUMMARY:x", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const caldavAnswer = (resources: { ics: string }[]) => ({ kind: "snapshot" as const, resources: resources.map((r) => ({ ...r, calendarId: DAV })) });

  it("maps the resources with the app's ICS mapper and infers deletions only inside the window", () => {
    const mirrored = [
      { externalEventId: "old", calendarId: DAV, startsAt: "2030-03-06T09:00:00Z", endsAt: "2030-03-06T10:00:00Z" },
      { externalEventId: "far", calendarId: DAV, startsAt: "2031-06-06T09:00:00Z", endsAt: "2031-06-06T10:00:00Z" },
    ];
    const plan = planServerMirror("caldav", caldavAnswer([{ ics: ics("new", "20300306T090000Z", "20300306T100000Z") }]), mirrored, null, range);
    expect(plan.events.map((e) => e.externalEventId)).toEqual(["new"]);
    expect(plan.events[0].calendarId).toBe(DAV);
    expect(plan.deletedExternalIds).toEqual(["old"]);
    expect(plan.cursor).toBeUndefined();
  });

  it("reads a floating time in the owner's zone, as their device does", () => {
    const floating = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//t//EN", "BEGIN:VEVENT", "UID:f1", "DTSTAMP:20300101T000000Z",
      "DTSTART:20300306T090000", "DTEND:20300306T100000", "SUMMARY:x", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const plan = planServerMirror("caldav", caldavAnswer([{ ics: floating }]), [], "America/Los_Angeles", range);
    expect(plan.events[0].startsAt).toBe("2030-03-06T17:00:00.000Z");
  });

  it("maps an ICS feed (one resource, no calendar tag) as the desktop does", () => {
    const plan = planServerMirror(
      "ics",
      { kind: "snapshot", resources: [{ ics: ics("feed-1", "20300306T090000Z", "20300306T100000Z") }] },
      [{ externalEventId: "gone", calendarId: "", startsAt: "2030-03-07T09:00:00Z", endsAt: "2030-03-07T10:00:00Z" }],
      null,
      range,
    );
    expect(plan.events.map((e) => e.externalEventId)).toEqual(["feed-1"]);
    expect(plan.events[0].calendarId).toBeUndefined();
    expect(plan.deletedExternalIds).toEqual(["gone"]);
    expect(plan.cursor).toBeUndefined();
  });

  it("infers nothing when a resource didn't parse", () => {
    const mirrored = [{ externalEventId: "old", calendarId: DAV, startsAt: "2030-03-06T09:00:00Z", endsAt: "2030-03-06T10:00:00Z" }];
    const plan = planServerMirror(
      "caldav",
      caldavAnswer([{ ics: ics("new", "20300306T090000Z", "20300306T100000Z") }, { ics: "BEGIN:VCALENDAR\r\nnot ics" }]),
      mirrored,
      null,
      range,
    );
    expect(plan.deletedExternalIds).toEqual([]);
  });

  it("throws on a fetch where nothing parsed, never a mirror of nothing", () => {
    expect(() => planServerMirror("caldav", caldavAnswer([{ ics: "<html>portal</html>" }]), [], null, range)).toThrow();
  });
});

describe("anchorAllDay · an all-day event keeps the zone its mirror row was written in", () => {
  // The app writes an all-day event at the viewer's local midnight. The server
  // has no viewer: it keeps the offset the stored row already has, so the app
  // and the server never rewrite each other's rows.
  const allDay = (id: string, from: string, to: string) =>
    planServerMirror(
      "google",
      answer({ events: [{ id, summary: id, start: { date: from }, end: { date: to }, calendarId: CAL }] }),
      [],
      null,
    ).events;

  it("keeps an unchanged day exactly as stored", () => {
    const stored = [{ externalEventId: "d1", calendarId: CAL, startsAt: "2030-03-04T23:00:00.000Z", endsAt: "2030-03-05T23:00:00.000Z" }];
    const [event] = anchorAllDay(allDay("d1", "2030-03-05", "2030-03-06"), stored, "UTC");
    expect([event.startsAt, event.endsAt]).toEqual(["2030-03-04T23:00:00.000Z", "2030-03-05T23:00:00.000Z"]);
  });

  it("moves a moved day with the stored row's offset", () => {
    const stored = [{ externalEventId: "d1", calendarId: CAL, startsAt: "2030-03-04T23:00:00.000Z", endsAt: "2030-03-05T23:00:00.000Z" }];
    const [event] = anchorAllDay(allDay("d1", "2030-03-07", "2030-03-09"), stored, "UTC");
    expect([event.startsAt, event.endsAt]).toEqual(["2030-03-06T23:00:00.000Z", "2030-03-08T23:00:00.000Z"]);
  });

  it("keeps a day east of UTC+12 (Auckland in summer, Kiritimati) on its own day", () => {
    const auckland = [{ externalEventId: "d1", calendarId: CAL, startsAt: "2027-01-14T11:00:00.000Z", endsAt: "2027-01-15T11:00:00.000Z" }];
    const [nz] = anchorAllDay(allDay("d1", "2027-01-15", "2027-01-16"), auckland, "Pacific/Auckland");
    expect([nz.startsAt, nz.endsAt]).toEqual(["2027-01-14T11:00:00.000Z", "2027-01-15T11:00:00.000Z"]);
    const kiri = [{ externalEventId: "d1", calendarId: CAL, startsAt: "2027-01-14T10:00:00.000Z", endsAt: "2027-01-15T10:00:00.000Z" }];
    const [k] = anchorAllDay(allDay("d1", "2027-01-16", "2027-01-17"), kiri, "Pacific/Kiritimati");
    expect([k.startsAt, k.endsAt]).toEqual(["2027-01-15T10:00:00.000Z", "2027-01-16T10:00:00.000Z"]);
  });

  it("writes a new one at midnight in the owner's saved zone", () => {
    const [event] = anchorAllDay(allDay("d2", "2030-03-05", "2030-03-06"), [], "America/New_York");
    expect([event.startsAt, event.endsAt]).toEqual(["2030-03-05T05:00:00.000Z", "2030-03-06T05:00:00.000Z"]);
  });

  it("writes a new one at UTC midnight when the owner saved no zone", () => {
    const [event] = anchorAllDay(allDay("d2", "2030-03-05", "2030-03-06"), [], null);
    expect([event.startsAt, event.endsAt]).toEqual(["2030-03-05T00:00:00.000Z", "2030-03-06T00:00:00.000Z"]);
  });

  it("leaves timed events alone", () => {
    const timed = planServerMirror(
      "google",
      answer({ events: [googleEvent("t1", "2030-03-06T09:00:00Z", "2030-03-06T10:00:00Z")] }),
      [],
      null,
    ).events;
    expect(anchorAllDay(timed, [], "America/New_York")).toEqual(timed);
  });
});

describe("syncServerAccount · one account", () => {
  it("writes the plan with the cursor it claimed, so a cursor the app moved since wins", async () => {
    const { deps, writes } = fakeDeps({
      read: async () => ({ kind: "ok", answer: answer({ events: [googleEvent("e1", "2030-03-06T09:00:00Z", "2030-03-06T10:00:00Z")] }) }),
    });
    expect(await syncServerAccount(deps, claimed())).toBe("synced");
    expect(writes).toHaveLength(1);
    expect(writes[0].expectedCursor).toBe('{"v":1,"calendars":{}}');
    expect(writes[0].cursor).toBe('{"v":1,"calendars":{"x":1}}');
    expect(writes[0].events.map((e) => e.externalEventId)).toEqual(["e1"]);
  });

  it("reads the mirror it diffs against from the sync window on", async () => {
    let since = "";
    const { deps } = fakeDeps({
      mirrored: async (_a, from) => {
        since = from;
        return [];
      },
    });
    await syncServerAccount(deps, claimed());
    expect(Date.parse(since)).toBeLessThanOrEqual(Date.parse(serverSyncWindow(NOW).timeMin));
  });

  it("keeps the cursor of a CalDAV account (a snapshot has none)", async () => {
    const { deps, writes } = fakeDeps({ read: async () => ({ kind: "ok", answer: { kind: "snapshot", resources: [] } }) });
    expect(await syncServerAccount(deps, claimed({ provider: "caldav", external_id: "https://dav.example.com/c/" }))).toBe("synced");
    expect(writes[0].cursor).toBeUndefined();
  });

  it("reports a write the app got to first as superseded", async () => {
    const { deps } = fakeDeps({ write: async () => "superseded" });
    expect(await syncServerAccount(deps, claimed())).toBe("superseded");
  });

  it("marks a revoked sign-in reauth and writes nothing", async () => {
    const { deps, writes, finished } = fakeDeps({ read: async () => ({ kind: "revoked" }) });
    expect(await syncServerAccount(deps, claimed())).toBe("reauth");
    expect(writes).toHaveLength(0);
    expect(finished).toEqual([{ id: "acct-1", kind: "reauth" }]);
  });

  it("skips an account the server holds no token for, quietly", async () => {
    const { deps, finished } = fakeDeps({ read: async () => ({ kind: "skipped", reason: "no_server_token" }) });
    expect(await syncServerAccount(deps, claimed())).toBe("skipped");
    expect(finished).toEqual([{ id: "acct-1", kind: "skipped", error: "no_server_token" }]);
  });

  it("records a failed read and never writes", async () => {
    const { deps, writes, finished } = fakeDeps({
      read: async () => {
        throw new Error("google_events_failed");
      },
    });
    expect(await syncServerAccount(deps, claimed())).toBe("failed");
    expect(writes).toHaveLength(0);
    expect(finished).toEqual([{ id: "acct-1", kind: "error", error: "google_events_failed" }]);
  });

  it("stores and logs only a fixed code, never a message that could hold a feed's address", async () => {
    const { deps, finished } = fakeDeps({
      read: async () => {
        throw new TypeError("error sending request for url (https://example.com/private/s3cr3t-token.ics)");
      },
    });
    const logged: string[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => logged.push(args.map(String).join(" "));
    try {
      expect(await syncServerAccount(deps, claimed({ provider: "ics", external_id: "feedkey" }))).toBe("failed");
    } finally {
      console.warn = warn;
    }
    expect(finished).toEqual([{ id: "acct-1", kind: "error", error: "sync_failed" }]);
    expect(logged.join("\n")).not.toMatch(/s3cr3t|example\.com|private/);
  });

  it("keeps a provider's own fixed code", async () => {
    const { deps, finished } = fakeDeps({
      read: async () => {
        throw new Error("ics_fetch_failed:404");
      },
    });
    await syncServerAccount(deps, claimed());
    expect(finished[0].error).toBe("ics_fetch_failed:404");
  });

  it("records a failed write", async () => {
    const { deps, finished } = fakeDeps({
      write: async () => {
        throw new Error("mirror refused");
      },
    });
    expect(await syncServerAccount(deps, claimed())).toBe("failed");
    expect(finished).toEqual([{ id: "acct-1", kind: "error", error: "mirror refused" }]);
  });
});

describe("runServerSync · a batch", () => {
  it("claims a capped batch and syncs each, one failure never stopping the rest", async () => {
    let limit = 0;
    const { deps, finished } = fakeDeps({
      read: async (account) => {
        if (account.id === "bad") throw new Error("boom");
        return { kind: "ok", answer: answer() };
      },
    });
    const summary = await runServerSync({
      ...deps,
      claim: async (n) => {
        limit = n;
        return [claimed({ id: "a" }), claimed({ id: "bad" }), claimed({ id: "c" })];
      },
    });
    expect(limit).toBe(SERVER_SYNC.batch);
    expect(summary).toMatchObject({ claimed: 3, synced: 2, failed: 1 });
    expect(finished.map((f) => f.id)).toEqual(["bad"]);
  });

  it("syncs a few accounts at a time, never more", async () => {
    let inFlight = 0;
    let peak = 0;
    const { deps } = fakeDeps({
      read: async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight -= 1;
        return { kind: "ok", answer: answer() };
      },
    });
    const accounts = Array.from({ length: 10 }, (_, i) => claimed({ id: `a${i}` }));
    await runServerSync({ ...deps, claim: async () => accounts }, { concurrency: 3 });
    expect(peak).toBe(3);
  });

  it("starts no account past its deadline; their claims lapse for the next run", async () => {
    let clock = 0;
    const { deps } = fakeDeps({
      read: async () => {
        clock += 1000;
        return { kind: "ok", answer: answer() };
      },
    });
    const accounts = Array.from({ length: 5 }, (_, i) => claimed({ id: `a${i}` }));
    const summary = await runServerSync(
      { ...deps, claim: async () => accounts },
      { concurrency: 1, deadlineMs: 2500, clock: () => clock },
    );
    expect(summary.synced).toBe(3);
    expect(summary.unstarted).toBe(2);
  });

  it("answers an empty run when nothing is due", async () => {
    const { deps } = fakeDeps();
    expect(await runServerSync({ ...deps, claim: async () => [] })).toMatchObject({ claimed: 0, synced: 0 });
  });
});

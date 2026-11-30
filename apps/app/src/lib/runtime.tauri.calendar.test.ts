// EB-2: on desktop, Google events come from calendar-google-web for every login
// (AC2). A login kept only in this Mac's keychain is published to the server once,
// then read through it (AC4); with no token anywhere it asks to reconnect. Outlook,
// CalDAV and ICS keep their native commands (AC5).
//
// The wire is faked at its two ends: Tauri's invoke() and fetch() to the function.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";

import { isRevokedSignIn } from "../features/calendar/hooks/use-calendar-sync";

const h = rs.hoisted(() => ({
  invoke: rs.fn(async (_cmd: string, _args?: Record<string, unknown>) => undefined as unknown),
}));
rs.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));

import { tauriRuntime } from "./runtime.tauri";

const WINDOW = { timeMin: "2026-11-01T00:00:00.000Z", timeMax: "2027-03-01T00:00:00.000Z" };
const GOOGLE_EVENT = { id: "g1", summary: "Standup", calendarId: "google:x@y.z:primary" };

type Answer = { status: number; body: unknown } | "offline";

/** fetch() for calendar-google-web answers in turn; every other request fails the test. */
function fakeFunction(answers: Answer[]) {
  const bodies: Record<string, unknown>[] = [];
  const spy = rs.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes("/functions/v1/calendar-google-web")) {
      throw new Error(`unexpected request: ${url}`);
    }
    bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    const answer = answers.shift();
    if (!answer || answer === "offline") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "Content-Type": "application/json" },
    });
  });
  return { spy, bodies };
}

const EVENTS: Answer = { status: 200, body: { events: [GOOGLE_EVENT] } };
const NO_ROW: Answer = { status: 409, body: { error: "google_not_connected" } };
const REVOKED: Answer = { status: 409, body: { error: "google_reauth" } };

function google(externalAccountId: string) {
  return tauriRuntime.calendar.fetchExternalEvents({
    provider: "google",
    externalAccountId,
    ...WINDOW,
    syncToken: null,
  });
}

function nativeCalls(): string[] {
  return h.invoke.mock.calls.map((call) => String(call[0]));
}

function publishes(): unknown[] {
  return h.invoke.mock.calls
    .filter((call) => call[0] === "calendar_google_publish_booking_token")
    .map((call) => call[1]);
}

beforeEach(() => {
  h.invoke.mockReset();
  h.invoke.mockResolvedValue(undefined);
});

afterEach(() => {
  rs.restoreAllMocks();
});

describe("desktop Google reads (EB-2)", () => {
  it("google reads go through calendar-google-web", async () => {
    const { bodies } = fakeFunction([EVENTS, EVENTS]);

    expect(await google("google:ada@example.com")).toEqual([GOOGLE_EVENT]);
    expect(await google("google:ada@example.com:work@group.calendar.google.com")).toEqual([
      GOOGLE_EVENT,
    ]);

    expect(bodies).toEqual([
      { action: "events", externalAccountId: "google:ada@example.com", ...WINDOW },
      {
        action: "events",
        externalAccountId: "google:ada@example.com:work@group.calendar.google.com",
        ...WINDOW,
      },
    ]);
    // No direct Google call from Rust, and no publish while the server has the token.
    expect(nativeCalls()).toEqual([]);
  });

  it("publishes a keychain-only login once, then reads through the server", async () => {
    const { bodies } = fakeFunction([NO_ROW, EVENTS, EVENTS]);

    expect(await google("google:bo@example.com")).toEqual([GOOGLE_EVENT]);
    expect(publishes()).toEqual([{ accountId: "google:bo@example.com" }]);

    // The next sync reads straight through the server.
    expect(await google("google:bo@example.com")).toEqual([GOOGLE_EVENT]);
    expect(publishes()).toHaveLength(1);
    expect(bodies.map((b) => b.action)).toEqual(["events", "events", "events"]);
    expect(nativeCalls()).not.toContain("calendar_google_events_sync");
  });

  it("publishes a picked calendar's login under the login id, once per login", async () => {
    // Both id forms of one login (google:{email} and google:{email}:{calId}) share
    // one keychain entry, the login's.
    fakeFunction([NO_ROW, NO_ROW, NO_ROW]);
    h.invoke.mockRejectedValue("google_calendar_missing_tokens:reconnect_google_account");

    await expect(google("google:cy@example.com:team@group.calendar.google.com")).rejects.toThrow();
    await expect(google("google:cy@example.com")).rejects.toThrow();
    await expect(google("google:cy@example.com:primary")).rejects.toThrow();

    expect(publishes()).toEqual([{ accountId: "google:cy@example.com" }]);
  });

  it("never loops on a 409 after a publish: once per login per session", async () => {
    const { bodies } = fakeFunction([NO_ROW, NO_ROW, NO_ROW, NO_ROW]);

    let first: unknown;
    try {
      await google("google:di@example.com");
    } catch (err) {
      first = err;
    }
    expect(first).toBeInstanceOf(Error);
    expect(isRevokedSignIn(first)).toBe(true);
    expect(publishes()).toHaveLength(1);
    expect(bodies).toHaveLength(2);

    await expect(google("google:di@example.com")).rejects.toThrow();
    expect(publishes()).toHaveLength(1);
    expect(bodies).toHaveLength(3);
  });

  it("no token anywhere asks to reconnect", async () => {
    fakeFunction([NO_ROW]);
    h.invoke.mockRejectedValue("google_calendar_missing_tokens:reconnect_google_account");

    let caught: unknown;
    try {
      await google("google:ed@example.com");
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(isRevokedSignIn(caught)).toBe(true);
    expect(publishes()).toEqual([{ accountId: "google:ed@example.com" }]);
  });

  it("a revoked login asks to reconnect, without publishing", async () => {
    fakeFunction([REVOKED]);

    let caught: unknown;
    try {
      await google("google:fi@example.com");
    } catch (err) {
      caught = err;
    }
    expect(isRevokedSignIn(caught)).toBe(true);
    expect(publishes()).toEqual([]);
  });

  it("offline fails quietly: a throw that is not reauth, and no publish", async () => {
    fakeFunction(["offline"]);

    let caught: unknown;
    try {
      await google("google:gu@example.com");
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(isRevokedSignIn(caught)).toBe(false);
    expect(publishes()).toEqual([]);
  });

  it("a publish that fails for a passing reason (offline, signed out) can be tried again", async () => {
    fakeFunction([NO_ROW, NO_ROW, EVENTS]);
    h.invoke.mockRejectedValueOnce("sign_in_required");

    let caught: unknown;
    try {
      await google("google:ha@example.com");
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(isRevokedSignIn(caught)).toBe(false);

    expect(await google("google:ha@example.com")).toEqual([GOOGLE_EVENT]);
    expect(publishes()).toHaveLength(2);
  });

  it("an answer without an events list throws, never reads as empty", async () => {
    fakeFunction([{ status: 200, body: { ok: true } }]);
    await expect(google("google:io@example.com")).rejects.toThrow();
  });

  it("outlook, caldav and ics still use the native commands", async () => {
    const { spy } = fakeFunction([]);
    h.invoke.mockResolvedValue([{ id: "n1" }]);

    expect(
      await tauriRuntime.calendar.fetchExternalEvents({
        provider: "microsoft",
        externalAccountId: "outlook:jo@example.com",
        ...WINDOW,
        syncToken: null,
      }),
    ).toEqual([{ id: "n1" }]);
    await tauriRuntime.calendar.fetchExternalEvents({
      provider: "caldav",
      externalAccountId: "https://dav.example.com/cal/home/",
      ...WINDOW,
      syncToken: JSON.stringify({
        kind: "caldav",
        serverUrl: "https://dav.example.com",
        username: "jo",
      }),
    });
    await tauriRuntime.calendar.fetchExternalEvents({
      provider: "ics",
      externalAccountId: "feed-1",
      ...WINDOW,
      syncToken: null,
    });

    expect(h.invoke.mock.calls).toEqual([
      ["calendar_outlook_events_sync", { accountId: "outlook:jo@example.com", ...WINDOW }],
      [
        "calendar_caldav_events_sync",
        {
          serverUrl: "https://dav.example.com",
          username: "jo",
          calendarUrl: "https://dav.example.com/cal/home/",
          ...WINDOW,
        },
      ],
      ["calendar_ics_fetch", { feedId: "feed-1" }],
    ]);
    expect(spy).not.toHaveBeenCalled();
  });
});

// EB-2 validator MAJOR: a stored token the server can't use right now answers
// 503 google_unavailable. That is an ordinary, quiet sync error: no Reconnect,
// no publish. A revoked login (invalid_grant → google_reauth) still asks to reconnect.
describe("desktop Google reads: an unusable server token stays quiet", () => {
  const UNAVAILABLE: Answer = { status: 503, body: { error: "google_unavailable" } };

  async function caught(externalAccountId: string): Promise<unknown> {
    try {
      await google(externalAccountId);
    } catch (err) {
      return err;
    }
    throw new Error("expected the read to fail");
  }

  it("503 google_unavailable is a quiet error, without publishing", async () => {
    fakeFunction([UNAVAILABLE]);
    const err = await caught("google:jo@example.com");
    expect(err).toBeInstanceOf(Error);
    expect(isRevokedSignIn(err)).toBe(false);
    expect(publishes()).toEqual([]);
  });

  it("503 google_unavailable after a publish is still quiet, and the next sync reads again", async () => {
    const { bodies } = fakeFunction([NO_ROW, UNAVAILABLE, EVENTS]);
    const err = await caught("google:ka@example.com");
    expect(isRevokedSignIn(err)).toBe(false);
    expect(publishes()).toHaveLength(1);

    expect(await google("google:ka@example.com")).toEqual([GOOGLE_EVENT]);
    expect(publishes()).toHaveLength(1);
    expect(bodies).toHaveLength(3);
  });

  it("a revoked login still asks to reconnect", async () => {
    fakeFunction([REVOKED]);
    expect(isRevokedSignIn(await caught("google:li@example.com"))).toBe(true);
  });
});

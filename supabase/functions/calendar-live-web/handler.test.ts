// Storing a CalDAV password for live availability (booking-live-availability):
// the signed-in host sends it once for one of their own CalDAV calendars; the
// function checks it against the server, keeps it encrypted, never answers it
// back, and forgets it on request. The desktop keychain copy stays as it is.

import { describe, expect, it } from "@rstest/core";

import { decryptToken } from "../_shared/token-cipher.ts";
import { type CaldavWebDeps, handleCaldavWeb } from "./handler.ts";

const SECRET = "test-encryption-secret-0123456789abcdef";
const ME = "user-me";
const DESCRIPTOR = JSON.stringify({
  kind: "caldav",
  serverUrl: "https://dav.example.com/",
  username: "robin",
  calendarUrl: "https://dav.example.com/calendars/robin/work/",
  calendarName: "Work",
});

/** A three-part token with a readable payload, as personBearer requires. */
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const GOOD = `${b64({ alg: "HS256" })}.${b64({ sub: ME, role: "authenticated" })}.sig`;

type Row = { user_id: string; provider: string; account_key: string; access_token_enc: string; refresh_token_enc: string | null };

function world(over: Partial<CaldavWebDeps> = {}) {
  const rows: Row[] = [];
  const checked: string[] = [];
  const accounts = [
    { id: "acct-cal", owner_id: ME, provider: "caldav", external_id: "https://dav.example.com/calendars/robin/work/", sync_token: DESCRIPTOR },
    { id: "acct-ics", owner_id: ME, provider: "ics", external_id: "Uppa9axJuVpogbYM", sync_token: '{"kind":"ics"}' },
    { id: "acct-g", owner_id: ME, provider: "google", external_id: "google:me@example.com", sync_token: null },
    { id: "acct-theirs", owner_id: "someone-else", provider: "caldav", external_id: "x", sync_token: DESCRIPTOR },
  ];
  const deps: CaldavWebDeps = {
    auth: {
      getUser: async (jwt: string) =>
        jwt === GOOD ? { data: { user: { id: ME } }, error: null } : { data: { user: null }, error: { message: "bad" } },
    } as CaldavWebDeps["auth"],
    encryptionSecret: SECRET,
    accounts: async (userId) => accounts.filter((a) => a.owner_id === userId),
    storedKeys: async (userId, provider) =>
      rows.filter((r) => r.user_id === userId && r.provider === provider).map((r) => r.account_key),
    save: async (row) => {
      const i = rows.findIndex((r) => r.user_id === row.user_id && r.provider === row.provider && r.account_key === row.account_key);
      if (i >= 0) rows[i] = row;
      else rows.push(row);
      return { error: null };
    },
    remove: async (userId, provider, key) => {
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i].user_id === userId && rows[i].provider === provider && rows[i].account_key === key) rows.splice(i, 1);
      }
      return { error: null };
    },
    checkIcs: async (url) => (url.includes("down") ? "unreachable" : "ok"),
    check: async (_desc, password) => {
      checked.push(password);
      return password === "right" ? "ok" : "auth_failed";
    },
    ...over,
  };
  return { deps, rows, checked };
}

function post(body: unknown, auth = GOOD): Request {
  return new Request("https://fn.example/calendar-live-web", {
    method: "POST",
    headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("calendar-live-web", () => {
  it("refuses a caller without a session", async () => {
    const { deps } = world();
    const res = await handleCaldavWeb(post({ action: "status" }, "bad"), deps);
    expect(res.status).toBe(401);
  });

  it("checks the password against the server, then stores it encrypted for that server and username", async () => {
    const { deps, rows, checked } = world();
    const res = await handleCaldavWeb(post({ action: "store", accountId: "acct-cal", password: "right" }), deps);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("right");
    expect(checked).toEqual(["right"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: ME, provider: "caldav", account_key: "https://dav.example.com/|robin" });
    expect(rows[0].refresh_token_enc).not.toContain("right");
    expect(await decryptToken(rows[0].refresh_token_enc!, SECRET, ME)).toBe("right");
  });

  it("stores nothing when the server refuses the password", async () => {
    const { deps, rows } = world();
    const res = await handleCaldavWeb(post({ action: "store", accountId: "acct-cal", password: "wrong" }), deps);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("caldav_auth_failed");
    expect(rows).toHaveLength(0);
  });

  it("only takes a password for the caller's own CalDAV calendar", async () => {
    const { deps, rows } = world();
    for (const accountId of ["acct-theirs", "acct-g", "nope"]) {
      const res = await handleCaldavWeb(post({ action: "store", accountId, password: "right" }), deps);
      expect(res.status).toBe(404);
    }
    expect(rows).toHaveLength(0);
  });

  it("refuses an empty password", async () => {
    const { deps } = world();
    const res = await handleCaldavWeb(post({ action: "store", accountId: "acct-cal", password: "" }), deps);
    expect(res.status).toBe(400);
  });

  it("says which of the caller's CalDAV calendars the server can read, never the password", async () => {
    const { deps } = world();
    await handleCaldavWeb(post({ action: "store", accountId: "acct-cal", password: "right" }), deps);
    const res = await handleCaldavWeb(post({ action: "status" }), deps);
    const body = await res.json();
    expect(body).toEqual({ live: ["acct-cal"] });
  });

  it("forgets the stored password", async () => {
    const { deps, rows } = world();
    await handleCaldavWeb(post({ action: "store", accountId: "acct-cal", password: "right" }), deps);
    const res = await handleCaldavWeb(post({ action: "forget", accountId: "acct-cal" }), deps);
    expect(res.status).toBe(200);
    expect(rows).toHaveLength(0);
  });

  it("answers 503 when the server has no encryption secret", async () => {
    const { deps } = world({ encryptionSecret: "" });
    const res = await handleCaldavWeb(post({ action: "store", accountId: "acct-cal", password: "right" }), deps);
    expect(res.status).toBe(503);
  });

  it("stores an ICS feed's address encrypted, keyed by the calendar's feed id", async () => {
    const { deps, rows } = world();
    const res = await handleCaldavWeb(post({ action: "store_ics", accountId: "acct-ics", url: "webcal://example.com/team.ics" }), deps);
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).not.toContain("example.com");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: ME, provider: "ics", account_key: "Uppa9axJuVpogbYM" });
    expect(rows[0].refresh_token_enc).not.toContain("example.com");
    expect(await decryptToken(rows[0].refresh_token_enc!, SECRET, ME)).toBe("https://example.com/team.ics");
    const status = await handleCaldavWeb(post({ action: "status" }), deps);
    expect(await status.json()).toEqual({ live: ["acct-ics"] });
  });

  it("refuses an address that isn't the one the calendar was added with", async () => {
    const { deps, rows } = world();
    const res = await handleCaldavWeb(post({ action: "store_ics", accountId: "acct-ics", url: "https://example.com/other.ics" }), deps);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("ics_url_mismatch");
    expect(rows).toHaveLength(0);
  });

  it("refuses an http address and a feed it can't read", async () => {
    const { deps, rows } = world();
    const insecure = await handleCaldavWeb(post({ action: "store_ics", accountId: "acct-ics", url: "http://example.com/team.ics" }), deps);
    expect(insecure.status).toBe(400);
    const down = world({ checkIcs: async () => "unreachable" });
    const res = await handleCaldavWeb(post({ action: "store_ics", accountId: "acct-ics", url: "https://example.com/team.ics" }), down.deps);
    expect(res.status).toBe(502);
    expect(rows).toHaveLength(0);
    expect(down.rows).toHaveLength(0);
  });

  it("only takes an ICS address for the caller's own ICS calendar", async () => {
    const { deps } = world();
    const res = await handleCaldavWeb(post({ action: "store_ics", accountId: "acct-cal", url: "https://example.com/team.ics" }), deps);
    expect(res.status).toBe(404);
  });

  it("forgets a stored ICS address", async () => {
    const { deps, rows } = world();
    await handleCaldavWeb(post({ action: "store_ics", accountId: "acct-ics", url: "https://example.com/team.ics" }), deps);
    const res = await handleCaldavWeb(post({ action: "forget", accountId: "acct-ics" }), deps);
    expect(res.status).toBe(200);
    expect(rows).toHaveLength(0);
  });
});

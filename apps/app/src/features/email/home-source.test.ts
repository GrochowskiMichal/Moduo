// HW-18 — Home's Inbox reads the engine Mail's provider binds, never one of its
// own: the web state at once on the web, else it waits for the engine, then
// reads the accounts, the true counts and the three places in one go.

import { describe, expect, it } from "@rstest/core";

import { mailViewKey } from "@/lib/runtime.types.mail-engine";

import { readMailHome, readMailHomeFrom } from "./home-source";
import { createMailStore } from "./store/mail-store";
import { createFakeMailEngine } from "./testing/fake-engine";
import { FIXTURE_NOW_MS, generateFixture } from "./testing/fixture";

const engine = () =>
  createFakeMailEngine({
    fixture: generateFixture({ messages: 400 }),
    now: () => FIXTURE_NOW_MS,
  });

describe("Home's mail read", () => {
  it("is the web state on the web, without an engine", async () => {
    const snap = await readMailHome(null, true);
    expect(snap.web).toBe(true);
    expect(snap.inbox).toEqual([]);
  });

  it("reads the accounts, the Inbox's true unread count and the three places", async () => {
    const e = engine();
    const snap = await readMailHome(e, false);
    expect(snap.web).toBe(false);
    expect(snap.accounts.length).toBeGreaterThan(0);
    expect(snap.inbox.length).toBeGreaterThan(0);
    const counts = await e.counts();
    expect(snap.counts?.byViewKey[mailViewKey({ kind: "unified", role: "inbox" })]).toBe(
      counts.byViewKey[mailViewKey({ kind: "unified", role: "inbox" })],
    );
  });

  it("waits for Mail's provider to bind the engine, then reads it", async () => {
    const store = createMailStore();
    let settled = false;
    const read = readMailHomeFrom(store, false).then((s) => {
      settled = true;
      return s;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    store.setState({ engine: engine() });
    const snap = await read;
    expect(snap.accounts.length).toBeGreaterThan(0);
  });
});

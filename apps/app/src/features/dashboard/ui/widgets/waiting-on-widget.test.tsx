// HW-20 — Waiting on (W14): the tile's state from its two reads, the mail it
// shows on a client's page, the engine's Follow-ups as rows, and Space on a
// row pressing Got it (H37 b).

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render } from "@testing-library/react";

import { waitingOnForHome, type WaitingOnItem } from "@/features/tasks/home-waiting";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { waitingMailOf } from "../../context/dashboard-data-context";
import { scopeWaitingMail } from "../../engine/page-scope";
import { ROW_CONTROL_SELECTOR } from "../../kit/keys";
import { tileStatus } from "../../kit/source-gate";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { type WaitingOnActions, WaitingOnView } from "./waiting-on-parts";
import { waitingOnSignals } from "./waiting-on-widget";

afterEach(cleanup);

const READY = { loading: false, error: false, updatedAt: 1000 };
const LOADING = { loading: true, error: false, updatedAt: null };
const FAILED_FIRST = { loading: false, error: true, updatedAt: null };

describe("Waiting on's state from its reads (HW-20, AC5)", () => {
  it("stays loading while the tasks load, even when the mail has landed", () => {
    const s = waitingOnSignals(LOADING, LOADING, READY);
    expect(tileStatus(s, false).state).toBe("loading");
  });

  it("stays loading until the mail's first read lands", () => {
    const s = waitingOnSignals(READY, READY, LOADING);
    expect(tileStatus(s, false).state).toBe("loading");
  });

  it("a first failed mail read is the error state with Retry (AC13)", () => {
    const s = waitingOnSignals(READY, READY, FAILED_FIRST);
    expect(tileStatus(s, false).state).toBe("error");
  });

  it("a later failed mail read keeps what's shown, from the older read", () => {
    const s = waitingOnSignals(READY, READY, { loading: false, error: true, updatedAt: 400 });
    expect(tileStatus(s, false)).toMatchObject({ state: "ready", stale: true, updatedAt: 400 });
  });

  it("a failed first tasks read is the error state", () => {
    const s = waitingOnSignals(FAILED_FIRST, FAILED_FIRST, READY);
    expect(tileStatus(s, false).state).toBe("error");
  });

  it("mail not shown (web, or switched off) never holds or fails the tile", () => {
    expect(tileStatus(waitingOnSignals(READY, READY, null), false)).toMatchObject({
      state: "ready",
      stale: false,
    });
  });
});

describe("Waiting on's mail (HW-20)", () => {
  const thread = (over: Partial<MailThreadRow>): MailThreadRow =>
    ({
      threadId: "t1",
      subject: "Invoice 2026-114",
      senders: [{ name: "Me", email: "me@studio.pl" }],
      to: [{ name: "Łukasz Wiśniewski", email: "lukasz@northwind.pl" }],
      lastDateMs: 100,
      followUpAtMs: 500,
      ...over,
    }) as MailThreadRow;

  it("names whom you wrote to, ages from the newest message, keeps the due time", () => {
    expect(waitingMailOf([thread({})])).toEqual([
      {
        threadId: "t1",
        subject: "Invoice 2026-114",
        who: "Łukasz Wiśniewski",
        whoEmail: "lukasz@northwind.pl",
        sinceMs: 100,
        dueMs: 500,
      },
    ]);
  });

  it("leaves out threads with no reminder and names an empty subject as Mail does", () => {
    const rows = waitingMailOf([
      thread({ followUpAtMs: null }),
      thread({ threadId: "t2", subject: " " }),
    ]);
    expect(rows.map((r) => [r.threadId, r.subject])).toEqual([["t2", "(No subject)"]]);
  });

  it("with no recipients (the desktop engine's rows) names the other side, never you", () => {
    const row = thread({
      to: undefined,
      senders: [
        { name: "Me", email: "Me@Studio.pl" },
        { name: "Jonas Schmidt", email: "jonas@northwind.pl" },
      ],
    });
    expect(waitingMailOf([row], new Set(["me@studio.pl"]))[0]).toMatchObject({
      who: "Jonas Schmidt",
      whoEmail: "jonas@northwind.pl",
    });
    const alone = thread({ to: undefined, senders: [{ name: "Me", email: "me@studio.pl" }] });
    expect(waitingMailOf([alone], new Set(["me@studio.pl"]))[0]).toMatchObject({
      who: "No reply yet",
      whoEmail: null,
    });
  });

  it("at Any time shows a wait made this minute, even one a little ahead of our clock", () => {
    const mail = waitingMailOf([thread({ lastDateMs: 10_000 })]);
    const items = waitingOnForHome({
      tasks: [],
      waiting: [],
      me: "u-me",
      personName: () => null,
      projectNames: new Map(),
      mail,
      minDays: 0,
      nowMs: 9_000,
    });
    expect(items.map((i) => i.key)).toEqual(["mail:t1"]);
  });

  it("on a client's page shows only mail to the client's people; elsewhere none", () => {
    const rows = [
      { whoEmail: "lukasz@northwind.pl" },
      { whoEmail: "ana@other.com" },
      { whoEmail: null },
    ];
    expect(scopeWaitingMail(rows, { emails: [], domains: ["northwind.pl"] })).toEqual([rows[0]]);
    expect(scopeWaitingMail(rows, null)).toEqual([]);
  });
});

describe("Waiting on's rows (HW-20, AC11)", () => {
  const item: WaitingOnItem = {
    key: "task:t1",
    kind: "task",
    id: "t1",
    what: "Homepage illustrations",
    who: "Ana Nowak",
    whoId: "u-ana",
    where: "Waiting on, Website relaunch",
    sinceMs: 0,
    entryIds: ["w1"],
  };

  it("Space on a row presses Got it, not Nudge (its first row control)", () => {
    const actions: WaitingOnActions = {
      gotIt: rs.fn(),
      undo: rs.fn(),
      nudge: rs.fn(),
      open: rs.fn(),
    };
    const { container } = render(
      <TileActionsProvider
        actions={{ expand: () => {}, openSettings: () => {}, openModule: null, expanded: false }}
      >
        <TileBoxProvider box={{ width: 346, height: 382 }}>
          <WaitingOnView
            rows={[{ item, done: false }]}
            actions={actions}
            canWrite
            size="2x2"
            nowMs={3 * 86_400_000}
          />
        </TileBoxProvider>
      </TileActionsProvider>,
    );
    const row = container.querySelector("[data-row]");
    const first = row?.querySelector<HTMLElement>(ROW_CONTROL_SELECTOR);
    first?.click();
    expect(actions.gotIt).toHaveBeenCalledTimes(1);
    expect(actions.nudge).not.toHaveBeenCalled();
  });
});

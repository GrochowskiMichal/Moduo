// S22: while the Screener is on, mail from new senders waits in New senders: it
// neither notifies nor counts on the Dock badge until you allow it.
import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";

import { DEFAULT_MAIL_BEHAVIOR } from "../engine/behavior";
import { createMailController } from "../engine/controller";
import { createMailStore } from "../store/mail-store";
import { createFakeMailEngine } from "../testing/fake-engine";
import { NW } from "../testing/v4-conversations";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { followNotifyModes, resetNotifyModesForTest, setNotifyMode } from "./notify-modes";

const flush = async (n = 4) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const HELD = "v4:j1";

beforeEach(() => {
  window.localStorage.clear();
  resetNotifyModesForTest();
});
afterEach(() => resetNotifyModesForTest());

async function setup(screener: boolean) {
  const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
  await engine.applyOp({ kind: "mark_unread", threadIds: [HELD] });
  const store = createMailStore();
  const notes: (string | undefined)[] = [];
  const controller = createMailController({
    engine,
    store,
    behavior: { ...DEFAULT_MAIL_BEHAVIOR, screener },
    now: () => V4_NOW_MS,
    notify: (_title, _body, threadId) => notes.push(threadId),
    sweepMs: 600_000,
  });
  await controller.start();
  setNotifyMode("u1", NW, "all");
  const stop = followNotifyModes({ userId: "u1", engine, store, controller });
  await flush();
  notes.length = 0;
  return { engine, store, controller, notes, stop };
}

describe("the Screener holds new senders' mail (S22)", () => {
  it("held mail doesn't notify while the Screener is on", async () => {
    const s = await setup(true);
    s.engine.emitEvent({ kind: "new_mail", accountId: NW, threadIds: [HELD] });
    await flush();
    expect(s.notes).not.toContain(HELD);
    s.stop();
    s.controller.stop();
  });

  it("with the Screener off it notifies as any mail", async () => {
    const s = await setup(false);
    s.engine.emitEvent({ kind: "new_mail", accountId: NW, threadIds: [HELD] });
    await flush();
    expect(s.notes).toContain(HELD);
    s.stop();
    s.controller.stop();
  });

  it("held unread mail stays off the badge while the Screener is on", async () => {
    const on = await setup(true);
    const off = await setup(false);
    expect(on.store.getState().badge).toBe(off.store.getState().badge - 1);
    for (const s of [on, off]) {
      s.stop();
      s.controller.stop();
    }
  });
});

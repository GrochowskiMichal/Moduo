// S20: Mail v4's notification modes follow the flag when `?mailv4=` flips it while the
// app runs: on, each account's mode sets the badge; off, the behavior's rules are back.
import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import { createMailStore } from "../store/mail-store";
import { createFakeMailEngine } from "../testing/fake-engine";
import { SignedIn, TEST_PERSON } from "../testing/signed-in";
import { HOME, NW } from "../testing/v4-conversations";
import { V4_NOW_MS } from "../testing/v4-fixture";
import { applyMailV4Param } from "../v4/flag";
import { resetNotifyModesForTest, setNotifyMode } from "../v4/notify-modes";
import { DEFAULT_MAIL_BEHAVIOR } from "./behavior";
import { MailEngineProvider } from "./mail-engine-provider";

const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};

beforeEach(() => {
  window.localStorage.clear();
  resetNotifyModesForTest();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetNotifyModesForTest();
});

describe("the v4 flag flipped mid-session (S20)", () => {
  it("notification modes start and stop with the flag", async () => {
    const engine = createFakeMailEngine({ scenario: ["v4"], now: () => V4_NOW_MS });
    const store = createMailStore();
    // Both accounts on None: with the modes on, the badge reads 0.
    setNotifyMode(TEST_PERSON, NW, "none");
    setNotifyMode(TEST_PERSON, HOME, "none");
    render(
      <SignedIn>
        <MailEngineProvider
          engine={engine}
          store={store}
          deps={{ behavior: DEFAULT_MAIL_BEHAVIOR, now: () => V4_NOW_MS, sweepMs: 600_000 }}
        />
      </SignedIn>,
    );
    await flush();
    const before = store.getState().badge;
    expect(before).toBeGreaterThan(0);
    applyMailV4Param("1");
    await flush();
    expect(store.getState().badge).toBe(0);
    applyMailV4Param("0");
    await flush();
    expect(store.getState().badge).toBe(before);
  });
});

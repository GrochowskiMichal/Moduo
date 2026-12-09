// Mail's desktop notifications keep quiet during the person's Quiet hours (S8).
import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";

import { applyTimeRegion, EMPTY_TIME_REGION, resetTimeRegionForTests } from "@/lib/time-region";

import { notifyDesktop } from "./notify-desktop";

const shown: string[] = [];
const original = window.Notification;

class FakeNotification {
  static permission = "granted";
  onclick: (() => void) | null = null;
  constructor(title: string) {
    shown.push(title);
  }
}

const clock = (h: number) => `${String(((h % 24) + 24) % 24).padStart(2, "0")}:00`;

/** Quiet hours around now (UTC), or off. */
function quiet(on: boolean) {
  const h = new Date().getUTCHours();
  applyTimeRegion({
    ...EMPTY_TIME_REGION,
    timeZone: "UTC",
    quietHours: { on, from: clock(h - 1), to: clock(h + 2) },
  });
}

beforeEach(() => {
  shown.length = 0;
  (window as { Notification: unknown }).Notification = FakeNotification;
});
afterEach(() => {
  (window as { Notification: unknown }).Notification = original;
  resetTimeRegionForTests();
});

describe("notifyDesktop and Quiet hours (S8)", () => {
  it("notifies outside Quiet hours", async () => {
    quiet(false);
    await notifyDesktop("Ines Ferreira", "Question", "t1");
    expect(shown).toEqual(["Ines Ferreira"]);
  });

  it("drops the notification during Quiet hours", async () => {
    quiet(true);
    await notifyDesktop("Ines Ferreira", "Question", "t1");
    expect(shown).toEqual([]);
  });
});

// Whether Mail v4 is offline right now (MV4-13): the browser says so, or the lab's
// `offline` fixture scenario does. First run and Today's line read it.

import { browserOffline } from "@/lib/sync/network";

import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";

export function offlineNow(): boolean {
  if (browserOffline()) return true;
  return mailEngineMode() === "fixture" && mailFixtureScenario().includes("offline");
}

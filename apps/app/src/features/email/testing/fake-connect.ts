// The lab's stand-in for a provider's sign-in at Mail v4's first run (MV4-13,
// 2a:first-error): on the fixture engine there is no browser sign-in. With the
// `connectFails` scenario Google refuses as #first-error quotes it; otherwise the lab
// moves on to the first sync of the v4 world (`noAccount` off, `firstSync` on) and
// reloads, as a fresh account would start syncing. Loaded only on the fixture engine.

const SCENARIO_KEY = "moduo:mail:fixture-scenario";

/** What Google says in #first-error. */
export const FIXTURE_REFUSAL = "Access blocked by your organisation's admin.";

export async function fixtureOAuth(scenario: readonly string[]): Promise<void> {
  await new Promise((r) => setTimeout(r, 400));
  if (scenario.includes("connectFails")) throw new Error(FIXTURE_REFUSAL);
  const next = [...scenario.filter((s) => s !== "noAccount" && s !== "firstSync"), "firstSync"];
  window.localStorage.setItem(SCENARIO_KEY, next.join(","));
  window.location.reload();
}

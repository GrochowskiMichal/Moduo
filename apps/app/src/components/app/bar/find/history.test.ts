import { afterEach, describe, expect, it } from "@rstest/core";

import { HISTORY_CAP, readHistory, rememberBarSearch, stepHistory } from "./history";

const ANA = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";

afterEach(() => localStorage.clear());

describe("↑ recalls earlier searches", () => {
  it("keeps searches newest first, once each, per person, capped", () => {
    rememberBarSearch(ANA, "acme");
    rememberBarSearch(ANA, "invoice  march");
    rememberBarSearch(ANA, "ACME");
    expect(readHistory(ANA)).toEqual(["ACME", "invoice march"]);
    expect(readHistory(BEN)).toEqual([]);
    for (let i = 0; i < HISTORY_CAP + 5; i += 1) rememberBarSearch(ANA, `query ${i}`);
    expect(readHistory(ANA)).toHaveLength(HISTORY_CAP);
    expect(readHistory(ANA)[0]).toBe(`query ${HISTORY_CAP + 4}`);
  });

  it("ignores one character and no one signed in", () => {
    rememberBarSearch(ANA, "a");
    rememberBarSearch(null, "acme");
    expect(readHistory(ANA)).toEqual([]);
    expect(readHistory(null)).toEqual([]);
  });

  it("fresh open, ↑ fills the newest, again the next, ↓ walks back to the empty line", () => {
    const history = ["acme invoice", "launch plan", "brief"];
    const first = stepHistory(history, -1, 1);
    expect(first).toEqual({ at: 0, text: "acme invoice" });
    const second = stepHistory(history, first?.at ?? -1, 1);
    expect(second).toEqual({ at: 1, text: "launch plan" });
    expect(stepHistory(history, 2, 1)).toBeNull();
    expect(stepHistory(history, 1, -1)).toEqual({ at: 0, text: "acme invoice" });
    expect(stepHistory(history, 0, -1)).toEqual({ at: -1, text: "" });
    expect(stepHistory(history, -1, -1)).toBeNull();
    expect(stepHistory([], -1, 1)).toBeNull();
  });
});

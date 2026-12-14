// The stream's ends (CF-8): the intro before the oldest message, the tail
// (your scheduled messages) after the newest. The virtualizer follows an
// append only when its last row's key changes, so the tail's key carries the
// newest row's: a message arriving above the tail still reads as an append.

import { describe, expect, it } from "@rstest/core";

import type { StreamItem } from "../timeline";
import { withEnds } from "./estimate";

const day = (key: string) => ({ type: "day", key, at: "2026-12-08" }) as unknown as StreamItem;

describe("withEnds", () => {
  it("puts the intro first and the tail last", () => {
    const rows = withEnds([day("a"), day("b")], true, true);
    expect(rows.map((r) => r.type)).toEqual(["intro", "day", "day", "tail"]);
  });

  it("leaves either out when it isn't drawn", () => {
    expect(withEnds([day("a")], false, false).map((r) => r.key)).toEqual(["a"]);
  });

  it("gives the tail a new key when a row is appended before it", () => {
    const before = withEnds([day("a")], false, true);
    const after = withEnds([day("a"), day("b")], false, true);
    expect(before.at(-1)?.key).not.toBe(after.at(-1)?.key);
    expect(after.at(-1)?.type).toBe("tail");
  });
});

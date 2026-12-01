// The cursor and picks (Mail v4 final pass): j after the cursor's row left the list on
// its own steps from where it was (L10), and `x` on a folded grouped sender picks every
// conversation in it (L6).
import { describe, expect, it } from "@rstest/core";

import { EMPTY_SELECTION, moveCursor, togglePicks } from "./selection";

const ids = ["a", "b", "c", "d"];

describe("moveCursor after the cursor's row left (L10)", () => {
  it("j takes the row that moved into its place, k the one above", () => {
    // "c" sat at index 2 and left: "d" is there now.
    const sel = { ...EMPTY_SELECTION, cursor: "c" };
    const left = ["a", "b", "d"];
    expect(moveCursor(left, sel, 1, 2).cursor).toBe("d");
    expect(moveCursor(left, sel, -1, 2).cursor).toBe("b");
  });

  it("clamps at the ends", () => {
    const sel = { ...EMPTY_SELECTION, cursor: "d" };
    expect(moveCursor(["a", "b", "c"], sel, 1, 3).cursor).toBe("c");
    expect(moveCursor(["b", "c"], { ...EMPTY_SELECTION, cursor: "a" }, -1, 0).cursor).toBe("b");
  });

  it("without a remembered place it starts at the top, as before", () => {
    expect(moveCursor(ids, { ...EMPTY_SELECTION, cursor: "gone" }, 1).cursor).toBe("a");
    expect(moveCursor(ids, EMPTY_SELECTION, 1, 2).cursor).toBe("a");
  });
});

describe("togglePicks on a folded grouped sender (L6)", () => {
  it("picks every conversation, then drops them all", () => {
    const on = togglePicks(EMPTY_SELECTION, "g1", ["g1", "g2", "g3"]);
    expect(on.picked).toEqual(["g1", "g2", "g3"]);
    expect(on.anchor).toBe("g1");
    expect(togglePicks(on, "g1", ["g1", "g2", "g3"]).picked).toEqual([]);
  });

  it("fills in a partly picked group", () => {
    const sel = { ...EMPTY_SELECTION, picked: ["x", "g2"] };
    expect(togglePicks(sel, "g1", ["g1", "g2"]).picked).toEqual(["x", "g2", "g1"]);
  });

  it("a plain row toggles alone", () => {
    expect(togglePicks(EMPTY_SELECTION, "a", ["a"]).picked).toEqual(["a"]);
    expect(togglePicks(EMPTY_SELECTION, "a", []).picked).toEqual(["a"]);
  });
});

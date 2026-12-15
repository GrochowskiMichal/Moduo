// HW-10 — Focus's checked rows (H27 a): kept while the tile or its box is on
// screen, dropped when the last one goes; unticking runs the check-off's Undo.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import {
  clearChecked,
  forgetChecked,
  keepUndo,
  markChecked,
  settleUnticked,
  untick,
  useCheckedRows,
} from "./focus-checked";

let seen: ReadonlyMap<string, number> = new Map();
function Holder({ id }: { id: string }) {
  seen = useCheckedRows(id);
  return null;
}

afterEach(() => {
  cleanup();
  clearChecked();
});

describe("Focus's checked rows", () => {
  it("keeps a checked row at its index while a holder is mounted", () => {
    render(<Holder id="w1" />);
    act(() => markChecked("w1", "t2", 1));
    expect([...seen]).toEqual([["t2", 1]]);
    // A second check of the same task keeps its first place.
    act(() => markChecked("w1", "t2", 4));
    expect(seen.get("t2")).toBe(1);
  });

  it("untick runs the check-off's Undo once, and the row keeps its place until the line-up has it", () => {
    render(<Holder id="w1" />);
    const undo = rs.fn();
    act(() => markChecked("w1", "t1", 0));
    keepUndo("w1", "t1", undo);
    expect(untick("w1", "t1")).toBe(true);
    expect(untick("w1", "t1")).toBe(false);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(seen.has("t1")).toBe(true);
    act(() => settleUnticked("w1", () => false));
    expect(seen.has("t1")).toBe(true);
    act(() => settleUnticked("w1", (id) => id === "t1"));
    expect(seen.has("t1")).toBe(false);
  });

  it("an untick while the check-off is on its way runs the Undo when it arrives", () => {
    render(<Holder id="w1" />);
    const undo = rs.fn();
    act(() => markChecked("w1", "t1", 0));
    expect(untick("w1", "t1")).toBe(true);
    expect(undo).not.toHaveBeenCalled();
    keepUndo("w1", "t1", undo);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("an Undo arriving after leaving Home isn't kept for a later check", () => {
    const old = rs.fn();
    keepUndo("w1", "t1", old);
    render(<Holder id="w1" />);
    act(() => markChecked("w1", "t1", 0));
    untick("w1", "t1");
    expect(old).not.toHaveBeenCalled();
  });

  it("never unticks a row it didn't check", () => {
    render(<Holder id="w1" />);
    expect(untick("w1", "t9")).toBe(false);
  });

  it("a refused check-off leaves the set", () => {
    render(<Holder id="w1" />);
    act(() => markChecked("w1", "t1", 0));
    act(() => forgetChecked("w1", "t1"));
    expect(seen.size).toBe(0);
  });

  it("is dropped when the last holder leaves, kept while another stays", async () => {
    const tile = render(<Holder id="w1" />);
    const box = render(<Holder id="w1" />);
    act(() => markChecked("w1", "t1", 0));
    box.unmount();
    await act(async () => {});
    expect(seen.has("t1")).toBe(true);
    tile.unmount();
    await act(async () => {});
    render(<Holder id="w1" />);
    expect(seen.size).toBe(0);
  });

  it("is one set per widget", () => {
    render(<Holder id="w2" />);
    act(() => markChecked("w1", "t1", 0));
    expect(seen.size).toBe(0);
  });
});

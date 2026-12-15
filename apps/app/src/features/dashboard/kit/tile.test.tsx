// HW-2: a row opens with one click anywhere, and its one-step controls
// (check, Join, Got it) are their own buttons, never nested in the row's.

import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { MoreLine, TileRow, TileRowControl } from "./tile";

afterEach(cleanup);

describe("TileRow", () => {
  it("opens from its own button, with the control beside it rather than inside", () => {
    const open = rstest.fn();
    const check = rstest.fn();
    render(
      <TileRow height={34} onClick={open} label="Book the offsite venue">
        <TileRowControl>
          <button type="button" onClick={check}>
            Complete
          </button>
        </TileRowControl>
        <span>Book the offsite venue</span>
      </TileRow>,
    );
    const row = screen.getByRole("button", { name: "Book the offsite venue" });
    const control = screen.getByRole("button", { name: "Complete" });
    expect(row.contains(control)).toBe(false);
    expect(document.querySelectorAll("button button")).toHaveLength(0);
    fireEvent.click(row);
    fireEvent.click(control);
    expect(open).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("is a plain row with no button when it opens nothing", () => {
    render(
      <TileRow height={34}>
        <span>Standup</span>
      </TileRow>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector("[data-row]")?.getAttribute("style")).toContain("height: 34px");
  });
});

describe("MoreLine", () => {
  it("never says 1 more", () => {
    const { container } = render(<MoreLine count={1} />);
    expect(container.textContent).not.toContain("1 more");
  });
});

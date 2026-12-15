// HW-2: a row opens with one click anywhere, and its one-step controls
// (check, Join, Got it) are their own buttons, never nested in the row's.

import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { MoreLine, Tile, TileRow, TileRowControl } from "./tile";
import { TileBoxProvider, TileNameProvider } from "./tile-box";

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

// HW-7: a widget the person renamed shows their name, wherever a body names it.
describe("a renamed widget", () => {
  const BOX = { width: 340, height: 320 };

  it("shows the person's name in the title row instead of the body's", () => {
    render(
      <TileBoxProvider box={BOX}>
        <TileNameProvider name="Client calls">
          <Tile name="Agenda">
            <span>Rows</span>
          </Tile>
        </TileNameProvider>
      </TileBoxProvider>,
    );
    expect(document.querySelector("[data-tile-title]")?.textContent).toBe("Client calls");
  });

  it("keeps the body's own name when it has none", () => {
    render(
      <TileBoxProvider box={BOX}>
        <TileNameProvider name={null}>
          <Tile name="Agenda">
            <span>Rows</span>
          </Tile>
        </TileNameProvider>
      </TileBoxProvider>,
    );
    expect(document.querySelector("[data-tile-title]")?.textContent).toBe("Agenda");
  });

  it("names the more line only where the body names it, and never cuts the count", () => {
    const named = render(
      <TileNameProvider name="Client calls">
        <MoreLine count={7} name="Agenda" />
      </TileNameProvider>,
    );
    expect(named.container.textContent).toBe("Client calls, 7 more");
    expect(named.container.querySelector("[data-keep]")?.textContent).toBe(", 7 more");
    cleanup();
    const plain = render(
      <TileNameProvider name="Client calls">
        <MoreLine count={7} />
      </TileNameProvider>,
    );
    expect(plain.container.textContent).toBe("7 more");
  });
});

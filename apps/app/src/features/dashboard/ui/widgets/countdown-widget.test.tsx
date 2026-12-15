// HW-42 (H77 a): a passed Countdown says so quietly, with Count up and Remove
// where the tile has room for them and only where each one acts.
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { WidgetSize } from "../../engine/types";
import { readFaceSettings } from "../../faces/faces";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { CountdownFace, type CountdownFaceProps, CountdownWidget } from "./countdown-widget";

afterEach(cleanup);

const PASSED: CountdownFaceProps["target"] = {
  state: "set",
  what: "Lisbon trip",
  on: "2026-12-12",
  kind: null,
};

function Passed({ size, ...rest }: Partial<CountdownFaceProps> & { size: WidgetSize }) {
  return (
    <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
      <CountdownFace
        settings={readFaceSettings("countdown", {})}
        target={PASSED}
        today="2026-12-14"
        setOn={null}
        dateOrder="day_month"
        {...rest}
      />
    </TileBoxProvider>
  );
}

describe("a passed countdown", () => {
  it("says so, with Count up and Remove that act", () => {
    const onCountUp = rs.fn();
    const onRemove = rs.fn();
    render(<Passed size="2x1" onCountUp={onCountUp} onRemove={onRemove} />);
    expect(screen.getByText("Passed 2 days ago")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Count up" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onCountUp).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("draws only the buttons that act (edit mode has no Remove)", () => {
    render(<Passed size="2x1" onCountUp={() => {}} />);
    expect(screen.getByRole("button", { name: "Count up" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("a small tile has no room for them: the words alone", () => {
    render(<Passed size="1x1" onCountUp={() => {}} onRemove={() => {}} />);
    expect(screen.getByText("Passed Sat")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the live tile", () => {
  // Every source it reads has a context (a key missing from the defaults crashed the tile).
  it("draws from its config outside a data provider", () => {
    render(
      <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x1")}>
        <CountdownWidget
          widget={{
            id: "w-count",
            type: "countdown",
            size: "2x1",
            x: 0,
            y: 0,
            config: {
              countdownMode: "date",
              countdownTitle: "Lisbon trip",
              countdownOn: "2099-01-01",
            },
          }}
          size="2x1"
          canWrite
          updateConfig={rs.fn()}
        />
      </TileBoxProvider>,
    );
    expect(screen.getByText("Lisbon trip")).toBeTruthy();
  });
});

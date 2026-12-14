// <FlagGate> (SF-8): its children only while the flag is on, else the fallback.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { render, screen } from "@testing-library/react";

const h = rs.hoisted(() => ({ on: false }));

rs.mock("../hooks/use-flag", () => ({ useFlag: () => h.on }));

import type { FlagKey } from "../lib/flags";
import { FlagGate } from "./flag-gate";

const KEY = "new-thing" as FlagKey;

afterEach(() => {
  h.on = false;
});

describe("FlagGate", () => {
  it("shows the fallback, or nothing, while the flag is off", () => {
    const { container, rerender } = render(<FlagGate flag={KEY}>new</FlagGate>);
    expect(container.textContent).toBe("");
    rerender(
      <FlagGate flag={KEY} fallback={<span>old</span>}>
        new
      </FlagGate>,
    );
    expect(screen.getByText("old")).toBeTruthy();
  });

  it("shows its children once the flag is on", () => {
    h.on = true;
    render(<FlagGate flag={KEY}>new</FlagGate>);
    expect(screen.getByText("new")).toBeTruthy();
  });
});

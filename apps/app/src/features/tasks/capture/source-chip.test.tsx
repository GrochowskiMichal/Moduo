// The capture's source chip (TV-U14, search-and-new 33 b): whatever is open starts as a
// "Link to: …" offer, unlinked, with the footer saying so, and links only once clicked;
// a "from this" action (chat's "Make a task") starts linked.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import type { CaptureSource } from "../../../lib/capture-source";
import { captureFooterHint, CaptureSourceChip, OFFER_NOTE, sourceStartsOn } from "./source-chip";

afterEach(cleanup);

function Harness({ source }: { source: CaptureSource }) {
  const [on, setOn] = useState(sourceStartsOn(source));
  return (
    <div>
      <CaptureSourceChip source={source} on={on} setOn={setOn} titleApi={{ current: null }} />
      <span data-testid="linked">{on ? "linked" : "not linked"}</span>
      <span data-testid="hint">
        {captureFooterHint({
          needsProject: false,
          unfiledFor: null,
          offered: !on,
        })}
      </span>
    </div>
  );
}

describe("the capture's source", () => {
  it("offers what's open, unlinked until clicked, and says so", () => {
    render(<Harness source={{ kind: "email", label: "Spring campaign: hero photos…" }} />);
    expect(screen.getByTestId("linked").textContent).toBe("not linked");
    expect(screen.getByTestId("hint").textContent).toBe(OFFER_NOTE);
    expect(OFFER_NOTE).toBe("Offered, not linked, until you click it");
    fireEvent.click(screen.getByRole("button", { name: "Link to: Spring campaign: hero photos…" }));
    expect(screen.getByTestId("linked").textContent).toBe("linked");
    expect(screen.getByText("From: Spring campaign: hero photos…")).toBeTruthy();
    expect(screen.getByTestId("hint").textContent).toBe("");
  });

  it("starts linked only when made from this (33 b)", () => {
    expect(sourceStartsOn({ kind: "note", label: "Brief" })).toBe(false);
    expect(sourceStartsOn(null)).toBe(false);
    expect(sourceStartsOn({ kind: "message", label: "Sofia", fromThis: true })).toBe(true);
    render(<Harness source={{ kind: "message", label: "Brief", fromThis: true }} />);
    expect(screen.getByTestId("linked").textContent).toBe("linked");
    expect(screen.queryByRole("button", { name: /Link to/ })).toBeNull();
  });

  it("keeps the footer's earlier hints first", () => {
    expect(captureFooterHint({ needsProject: true, unfiledFor: null, offered: true })).toBe(
      "A task for a team needs a project its members can see",
    );
    expect(captureFooterHint({ needsProject: false, unfiledFor: "Mike", offered: true })).toBe(
      "Unfiled. Mike finds it in My tasks",
    );
  });
});

// The capture's source chip (TV-U14) and Mail v4's offer (2a:bar-capture, AC52): an
// offered email starts as "Link to: …", unlinked, with the footer saying so, and links
// only once clicked; any other source starts linked, as before.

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
          offered: !!source.offer && !on,
        })}
      </span>
    </div>
  );
}

describe("the capture's source", () => {
  it("offers Mail v4's email, unlinked until clicked, and says so", () => {
    render(
      <Harness source={{ kind: "email", label: "Spring campaign: hero photos…", offer: true }} />,
    );
    expect(screen.getByTestId("linked").textContent).toBe("not linked");
    expect(screen.getByTestId("hint").textContent).toBe(OFFER_NOTE);
    expect(OFFER_NOTE).toBe("The email is offered, not linked, until you click it");
    fireEvent.click(screen.getByRole("button", { name: "Link to: Spring campaign: hero photos…" }));
    expect(screen.getByTestId("linked").textContent).toBe("linked");
    expect(screen.getByText("From: Spring campaign: hero photos…")).toBeTruthy();
    expect(screen.getByTestId("hint").textContent).toBe("");
  });

  it("keeps any other source linked from the start (today's From chip)", () => {
    expect(sourceStartsOn({ kind: "note", label: "Brief" })).toBe(true);
    expect(sourceStartsOn(null)).toBe(true);
    render(<Harness source={{ kind: "note", label: "Brief" }} />);
    expect(screen.getByTestId("linked").textContent).toBe("linked");
    expect(screen.queryByRole("button", { name: /Link to/ })).toBeNull();
  });

  it("keeps the footer's earlier hints first", () => {
    expect(captureFooterHint({ needsProject: true, unfiledFor: null, offered: true })).toBe(
      "A task for a team needs a project its members can see",
    );
    expect(captureFooterHint({ needsProject: false, unfiledFor: "Mike", offered: true })).toBe(
      "Unfiled · Mike finds it in My tasks",
    );
  });
});

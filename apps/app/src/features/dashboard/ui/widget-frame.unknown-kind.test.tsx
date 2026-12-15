// HW-1 (AC2): a kind a newer client saved draws as a quiet tile, with no
// module link and no other size to pick, and never crashes the grid.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { WidgetInstance, WidgetKind } from "../engine/types";
import { WidgetFrame } from "./widget-frame";

afterEach(cleanup);

const FUTURE: WidgetInstance = {
  id: "f1",
  type: "stocks-ticker" as WidgetKind,
  size: "4x2",
  x: 0,
  y: 0,
  config: {},
};

describe("a kind this client doesn't know", () => {
  it("draws a quiet Update Moduo tile", () => {
    render(<WidgetFrame widget={FUTURE} />);
    expect(screen.getByText("Update Moduo to see this widget")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("can still be removed in edit mode, but has no settings (no other size)", () => {
    render(
      <TooltipProvider>
        <WidgetFrame widget={FUTURE} editing onRemove={() => {}} onResize={() => {}} />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Remove widget" })).toBeTruthy();
    // HW-3: sizes live in settings, and an unknown kind has none.
    expect(screen.queryByRole("button", { name: "Widget settings" })).toBeNull();
  });
});

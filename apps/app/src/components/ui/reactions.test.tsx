// A reaction chip's hover card (after Slack's): the emoji large, who reacted,
// and its name (the caller's, else the standard one).
import { afterEach, beforeAll, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { type ReactionItem, Reactions } from "./reactions";
import { TooltipProvider } from "./tooltip";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(cleanup);

const THUMBS: ReactionItem = {
  key: "👍",
  count: 2,
  mine: true,
  label: "Thumbs up",
  who: "You and Anna",
};
const TOOTH: ReactionItem = { key: "🦷", count: 1, mine: false, label: "🦷", who: "Priya" };

function hover(items: ReactionItem[], glyph?: (key: string) => React.ReactNode | null) {
  render(
    <TooltipProvider delayDuration={0}>
      <Reactions items={items} onToggle={() => {}} glyph={glyph} />
    </TooltipProvider>,
  );
  fireEvent.focus(screen.getAllByRole("button")[0] as HTMLElement);
}

describe("reaction hover card", () => {
  it("shows who reacted and the emoji's name", async () => {
    hover([THUMBS]);
    expect((await screen.findAllByText("You and Anna")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Thumbs up").length).toBeGreaterThan(0);
  });

  it("names any other emoji by its standard name, never as the emoji again", async () => {
    hover([TOOTH]);
    expect((await screen.findAllByText("Tooth")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Priya").length).toBeGreaterThan(0);
    // The chip and the card each draw the emoji once; no third, as a name.
    expect(screen.getAllByText("🦷")).toHaveLength(2);
  });

  it("keeps the caller's own name over the standard one", async () => {
    hover([{ ...TOOTH, label: "Molar" }]);
    expect((await screen.findAllByText("Molar")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Tooth")).toBeNull();
  });

  it("names a custom emoji drawn as an image", async () => {
    hover([{ key: ":parrot:", count: 1, mine: false, label: ":parrot:", who: "Mike" }], (key) =>
      key === ":parrot:" ? <img alt="" /> : null,
    );
    expect((await screen.findAllByText(":parrot:")).length).toBeGreaterThan(0);
  });

  it("gives a clickable chip the pointer, a read-only one none", () => {
    render(
      <TooltipProvider>
        <Reactions items={[THUMBS]} onToggle={() => {}} />
        <Reactions items={[TOOTH]} disabled />
      </TooltipProvider>,
    );
    const [live, readOnly] = screen.getAllByRole("button") as HTMLElement[];
    expect(live?.className).toContain("cursor-pointer");
    expect(readOnly?.className).not.toContain("cursor-pointer");
  });
});

// HW-2 · "states" (AC5, AC13): every state a widget shows is drawn once, in
// the kit. Each is centred and quiet, with a line illustration from the app's
// greys and no full stop. A failed source keeps its last value with
// "Updated <time>"; a first failure shows the error state with a retry.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ILLUSTRATIONS } from "./illustrations";
import { SourceGate, tileStatus } from "./source-gate";
import { Stale, updatedLabel } from "./stale";
import { TileBoxProvider } from "./tile-box";
import { WidgetState, type WidgetStateKind } from "./widget-state";

afterEach(cleanup);

const BOX = { width: 328, height: 368 };

function inTile(node: React.ReactNode, box = BOX) {
  return render(<TileBoxProvider box={box}>{node}</TileBoxProvider>);
}

const DRAWN: WidgetStateKind[] = ["empty", "error", "noAccess", "notConnected", "web"];

describe("states", () => {
  it("has exactly the three generic line illustrations", () => {
    expect(Object.keys(ILLUSTRATIONS).sort()).toEqual(["empty", "error", "notConnected"]);
  });

  for (const kind of DRAWN) {
    it(`${kind}: centred, with a line illustration and its words, no full stop`, () => {
      inTile(<WidgetState kind={kind} title="Nothing here yet" detail="Quiet words" />);
      const state = screen.getByTestId("widget-state");
      expect(state.getAttribute("data-state")).toBe(kind);
      // Centred on both axes, text centred too (a tall tile: drawing above the words).
      expect(state.className).toContain("items-center");
      expect(state.className).toContain("justify-center");
      expect(state.className).toContain("text-center");
      const drawing = state.querySelector("svg");
      expect(drawing).toBeTruthy();
      expect(drawing?.getAttribute("aria-hidden")).toBe("true");
      // Greys only: strokes ride currentColor on the muted and subtle text tokens.
      expect(drawing?.innerHTML).not.toMatch(/#[0-9a-f]{3,8}|oklch|rgb\(/i);
      expect(screen.getByText("Nothing here yet")).toBeTruthy();
      expect(state.textContent?.trim().endsWith(".")).toBe(false);
    });
  }

  it("a short tile puts the drawing beside the words", () => {
    inTile(<WidgetState kind="empty" title="All done" />, { width: 328, height: 140 });
    expect(screen.getByTestId("widget-state").className).toContain("flex-row");
  });

  it("a narrow tile stacks the drawing over the words", () => {
    inTile(<WidgetState kind="empty" title="All done" />, { width: 160, height: 140 });
    expect(screen.getByTestId("widget-state").className).toContain("flex-col");
  });

  it("a widget can draw its own illustration in the same frame", () => {
    inTile(
      <WidgetState
        kind="empty"
        title="Your queue is empty"
        illustration={<path data-testid="own" d="M0 0h10" />}
      />,
    );
    expect(screen.getByTestId("own")).toBeTruthy();
  });

  it("loading is quiet: no drawing, no words on the tile, busy for assistive tech", () => {
    inTile(<WidgetState kind="loading" />);
    const state = screen.getByTestId("widget-state");
    expect(state.getAttribute("aria-busy")).toBe("true");
    expect(state.querySelector("svg")).toBeNull();
  });

  it("error: shows a retry that calls back", () => {
    let retried = 0;
    inTile(<WidgetState kind="error" title="Couldn't load your tasks" onRetry={() => retried++} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retried).toBe(1);
  });

  it("error: the retry's label can use the module's own words", () => {
    inTile(
      <WidgetState
        kind="error"
        title="Work couldn't sync"
        retryLabel="Retry now"
        onRetry={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: "Retry now" })).toBeTruthy();
  });

  it("rejects a full stop on an empty state's words in development", () => {
    expect(() => inTile(<WidgetState kind="empty" title="Your queue is empty." />)).toThrow();
  });

  describe("tileStatus: what a source's state means for the tile", () => {
    const src = (o: { loading?: boolean; error?: boolean; updatedAt?: number | null }) => ({
      loading: false,
      error: false,
      ...o,
    });

    it("loading only while there is no value yet", () => {
      expect(tileStatus(src({ loading: true }), true)).toEqual({
        state: "loading",
        stale: false,
        updatedAt: null,
      });
    });

    it("a first failure (no last value) is the error state, never the empty one", () => {
      expect(tileStatus(src({ error: true }), true).state).toBe("error");
      expect(tileStatus(src({ error: true, updatedAt: null }), true).state).toBe("error");
    });

    it("a later failure keeps the last value and is stale, with its time", () => {
      expect(tileStatus(src({ error: true, updatedAt: 1000 }), false)).toEqual({
        state: "ready",
        stale: true,
        updatedAt: 1000,
      });
    });

    it("a stale source with nothing in it is empty, still stale", () => {
      expect(tileStatus(src({ error: true, updatedAt: 1000 }), true)).toEqual({
        state: "empty",
        stale: true,
        updatedAt: 1000,
      });
    });

    it("fresh data is ready, or empty", () => {
      expect(tileStatus(src({ updatedAt: 5 }), false)).toEqual({
        state: "ready",
        stale: false,
        updatedAt: 5,
      });
      expect(tileStatus(src({}), true).state).toBe("empty");
    });
  });

  describe("Updated <time>", () => {
    it("says the time of the last good value, today", () => {
      const now = new Date(2026, 11, 14, 10, 40);
      const at = new Date(2026, 11, 14, 10, 31).getTime();
      const label = updatedLabel(at, now);
      expect(label.startsWith("Updated ")).toBe(true);
      expect(label).toMatch(/10:31/);
      expect(label).not.toMatch(/[.·]$/);
    });

    it("names the day when it's from an earlier day", () => {
      const now = new Date(2026, 11, 14, 10, 40);
      const at = new Date(2026, 11, 11, 18, 5).getTime();
      const label = updatedLabel(at, now);
      expect(label.startsWith("Updated ")).toBe(true);
      expect(label).not.toMatch(/10:31/);
      expect(label.length).toBeGreaterThan("Updated ".length);
    });

    it("draws as a quiet line that never cuts its time", () => {
      render(<Stale at={new Date(2026, 11, 14, 10, 31).getTime()} />);
      const line = screen.getByText(/^Updated /);
      expect(line.closest("[data-keep]")).toBeTruthy();
    });
  });

  describe("SourceGate: the one place a widget turns a source into a state", () => {
    const reload = () => Promise.resolve();
    const body = (stale: React.ReactNode) => (
      <div>
        <span>The rows</span>
        {stale}
      </div>
    );

    it("an error with a last value keeps the value and shows Updated", () => {
      inTile(
        <SourceGate
          source={{ loading: false, error: true, updatedAt: Date.now() - 60_000, reload }}
          isEmpty={false}
          empty={{ title: "Your queue is empty" }}
          errorTitle="Couldn't load your tasks"
        >
          {body}
        </SourceGate>,
      );
      expect(screen.getByText("The rows")).toBeTruthy();
      expect(screen.getByText(/^Updated /)).toBeTruthy();
      expect(screen.queryByTestId("widget-state")).toBeNull();
    });

    it("a first failure shows the error state with a retry that reloads", () => {
      let reloaded = 0;
      inTile(
        <SourceGate
          source={{
            loading: false,
            error: true,
            reload: () => {
              reloaded++;
              return Promise.resolve();
            },
          }}
          isEmpty
          empty={{ title: "Your queue is empty" }}
          errorTitle="Couldn't load your tasks"
        >
          {body}
        </SourceGate>,
      );
      expect(screen.getByTestId("widget-state").getAttribute("data-state")).toBe("error");
      expect(screen.queryByText("Your queue is empty")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(reloaded).toBe(1);
    });

    it("fresh data shows no Updated line", () => {
      inTile(
        <SourceGate
          source={{ loading: false, error: false, updatedAt: Date.now(), reload }}
          isEmpty={false}
          empty={{ title: "Your queue is empty" }}
        >
          {body}
        </SourceGate>,
      );
      expect(screen.getByText("The rows")).toBeTruthy();
      expect(screen.queryByText(/^Updated /)).toBeNull();
    });

    it("empty data shows the empty state in the widget's words", () => {
      inTile(
        <SourceGate
          source={{ loading: false, error: false, updatedAt: Date.now(), reload }}
          isEmpty
          empty={{ title: "Your queue is empty" }}
        >
          {body}
        </SourceGate>,
      );
      expect(screen.getByTestId("widget-state").getAttribute("data-state")).toBe("empty");
      expect(screen.getByText("Your queue is empty")).toBeTruthy();
    });
  });
});

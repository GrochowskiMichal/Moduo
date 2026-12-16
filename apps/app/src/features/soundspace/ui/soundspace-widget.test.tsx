// HW-44 — the live Soundspace tile on Home: the mix's name and state, one row
// per sound with its level, play or pause as the tile's one-step control, the
// empty state with a mix and "Add a sound", a reader's still view, and a
// copy that follows when another copy (the expanded box) saves the scene.
import { afterEach, beforeAll, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { WidgetInstance, WidgetSize } from "../../dashboard/engine/types";
import { TileBoxProvider } from "../../dashboard/kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../dashboard/kit/tile-boxes";
import { EMPTY_SCENE, sceneFromMix, sceneToConfig } from "../model";
import { SoundspaceExpanded } from "./soundspace-expanded";
import { SoundspaceWidget } from "./soundspace-widget";

beforeAll(() => {
  // Radix Slider measures its track.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

const widget = (config: Record<string, unknown>, size: WidgetSize = "2x2"): WidgetInstance => ({
  id: "w-sound",
  type: "soundspace",
  size,
  x: 0,
  y: 0,
  config,
});

function Live({
  config,
  size = "2x2",
  canWrite = true,
}: {
  config: Record<string, unknown>;
  size?: WidgetSize;
  canWrite?: boolean;
}) {
  return (
    <TooltipProvider>
      <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
        <SoundspaceWidget
          widget={widget(config, size)}
          size={size}
          canWrite={canWrite}
          updateConfig={() => {}}
        />
      </TileBoxProvider>
    </TooltipProvider>
  );
}

const RAINY = sceneToConfig(sceneFromMix("rainy", 0.7));

describe("the live Soundspace tile", () => {
  it("names the mix, says it's paused, and lists each sound with its level", () => {
    render(<Live config={RAINY} />);
    expect(screen.getAllByText("Rainy study").length).toBeGreaterThan(0);
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.getByText("Rain on window")).toBeTruthy();
    expect(screen.getByText("Alpha 10 Hz")).toBeTruthy();
    expect(document.body.textContent).not.toContain("·");
  });

  it("marks play as the tile's one-step control", () => {
    render(<Live config={RAINY} />);
    const play = screen.getByRole("button", { name: "Play the space" });
    expect(play.hasAttribute("data-one-step")).toBe(true);
  });

  it("an empty space offers a mix and Add a sound", () => {
    render(<Live config={sceneToConfig(EMPTY_SCENE)} />);
    expect(screen.getByText("Nothing in the mix yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rainy study" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a sound" })).toBeTruthy();
  });

  it("a reader sees the levels still, with no sliders and no Add", () => {
    render(<Live config={RAINY} canWrite={false} />);
    expect(screen.getByText("View only")).toBeTruthy();
    expect(screen.queryAllByRole("slider")).toHaveLength(0);
    expect(screen.queryByText("Add a sound")).toBeNull();
  });

  it("follows a scene another copy saved", () => {
    const view = render(<Live config={RAINY} />);
    expect(screen.getAllByText("Rainy study").length).toBeGreaterThan(0);
    view.rerender(<Live config={sceneToConfig(sceneFromMix("cabin", 0.7))} />);
    expect(screen.getByText("Wind in pines")).toBeTruthy();
    expect(screen.queryByText("Rain on window")).toBeNull();
  });
});

describe("Soundspace's expanded view", () => {
  const box = (config: Record<string, unknown>, canWrite = true) => (
    <TooltipProvider>
      <SoundspaceExpanded
        widget={widget(config)}
        canWrite={canWrite}
        updateConfig={() => {}}
        item="fire"
        close={() => {}}
      />
    </TooltipProvider>
  );

  it("has the mixes, the timer, every sound with Remove, and Add", () => {
    render(box(RAINY));
    expect(screen.getByRole("button", { name: "Cabin night" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Stop playing after" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Fireplace" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a sound" })).toBeTruthy();
  });

  it("a reader gets no Remove, no Add, and the mixes can't be loaded", () => {
    render(box(RAINY, false));
    expect(screen.queryByRole("button", { name: /^Remove / })).toBeNull();
    expect(screen.queryByText("Add a sound")).toBeNull();
    expect(
      (screen.getByRole("button", { name: "Cabin night" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("an empty space says so, quietly", () => {
    render(box(sceneToConfig(EMPTY_SCENE)));
    expect(screen.getByText("Nothing in the mix yet")).toBeTruthy();
  });
});

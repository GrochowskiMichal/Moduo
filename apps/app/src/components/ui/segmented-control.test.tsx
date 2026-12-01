// DS-2 — the current segment is a RAISED plate: lighter than its bg-muted track
// on dark (the old bg-card plate was darker, so the icon-only view switcher
// lost its current view), the white card + a shadow on light.
import { promises as fs } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import { blocksWithSelectors, cssBlocks, declarations } from "@/styles/css-blocks";

import { SegmentedControl } from "./segmented-control";
import { TooltipProvider } from "./tooltip";

afterEach(cleanup);

/** Lightness of an `oklch(L …)` value, resolving `var(--neutral-…)` once. */
function lightness(value: string, palette: Map<string, string>): number {
  const resolved = value.replace(/var\((--[\w-]+)\)/, (_, name: string) => palette.get(name) ?? "");
  const match = resolved.match(/oklch\(\s*([\d.]+)/);
  if (!match) throw new Error(`not an oklch value: ${value}`);
  return Number(match[1]);
}

describe("SegmentedControl raised plate", () => {
  it("renders the current segment on the raised-plate tokens, on a muted track", () => {
    render(
      <TooltipProvider>
        <SegmentedControl
          aria-label="View"
          value="board"
          onValueChange={() => {}}
          items={[
            { value: "list", label: "List" },
            { value: "board", label: "Board" },
          ]}
        />
      </TooltipProvider>,
    );
    const track = screen.getByRole("radiogroup", { name: "View" });
    expect(track.className).toContain("bg-muted");
    const current = screen.getByRole("radio", { name: "Board" });
    expect(current.getAttribute("data-state")).toBe("on");
    for (const cls of ["aria-checked:bg-control-raised", "aria-checked:shadow-control-raised"]) {
      expect(current.className).toContain(cls);
    }
    expect(current.className).not.toContain("bg-card");
  });

  it("keeps the plate on the icon-only switcher, where the tooltip owns data-state", () => {
    render(
      <TooltipProvider>
        <SegmentedControl
          aria-label="View icons"
          iconOnly
          value="board"
          onValueChange={() => {}}
          items={[
            { value: "list", ariaLabel: "List" },
            { value: "board", ariaLabel: "Board" },
          ]}
        />
      </TooltipProvider>,
    );
    const current = screen.getByRole("radio", { name: "Board" });
    // The tooltip trigger overwrites data-state, so the style must not depend on it.
    expect(current.getAttribute("data-state")).not.toBe("on");
    expect(current.getAttribute("aria-checked")).toBe("true");
    expect(current.className).toContain("aria-checked:bg-control-raised");
    expect(current.className).not.toMatch(/data-\[state=on\]/);
  });

  it("xs is the header switch: the chip rung and the title's 13 px, not the control rung's 14 (MOD-157)", () => {
    render(
      <TooltipProvider>
        <SegmentedControl
          aria-label="Show"
          size="xs"
          value="comments"
          onValueChange={() => {}}
          items={[
            { value: "all", label: "All" },
            { value: "comments", label: "Comments" },
          ]}
        />
      </TooltipProvider>,
    );
    const track = screen.getByRole("radiogroup", { name: "Show" });
    expect(track.getAttribute("data-size")).toBe("xs");
    expect(track.style.height).toBe("var(--ctrl-h-xs)");
    const segment = screen.getByRole("radio", { name: "All" });
    expect(segment.className).toContain("text-sm");
    expect(segment.className).not.toContain("text-base");
    expect(segment.className).toContain("px-2");
  });

  it("sm and default stay on the control rung's text-base (R1)", () => {
    render(
      <TooltipProvider>
        <SegmentedControl
          aria-label="Group"
          size="sm"
          value="a"
          onValueChange={() => {}}
          items={[
            { value: "a", label: "A" },
            { value: "b", label: "B" },
          ]}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("radiogroup", { name: "Group" }).style.height).toBe("var(--ctrl-h-sm)");
    expect(screen.getByRole("radio", { name: "A" }).className).toContain("text-base");
  });

  it("plate lighter than track on dark, on every dark surface", async () => {
    const blocks = cssBlocks(
      await fs.readFile(path.join(process.cwd(), "src/styles/tokens.css"), "utf8"),
    );
    const palette = declarations(blocksWithSelectors(blocks, [":root"])[0]);
    const formula = declarations(
      blocks.find(
        (b) => b.prelude.startsWith(":where(:root") && declarations(b).has("--state-hover"),
      )!,
    ).get("--control-raised");
    expect(formula).toBe("color-mix(in oklab, var(--foreground) 14%, var(--muted))");

    const dark = declarations(
      blocks.find(
        (b) => b.prelude === ':root, [data-theme="dark"]' && declarations(b).has("--foreground"),
      )!,
    );
    const foreground = lightness(dark.get("--foreground")!, palette);
    // The track (--muted) takes its lightness from the surface's well step
    // (specs/themes.md, tokens.css §4b); a tint never changes it.
    const darkSurfaces = blocks
      .map(declarations)
      .filter((d) => d.has("--s-well") && Number(d.get("--s-well")) < 0.5);
    // :root (Dark), the legacy data-shade bridge (Black), data-surface black and dark.
    expect(darkSurfaces).toHaveLength(4);

    for (const scope of darkSurfaces) {
      const track = Number(scope.get("--s-well"));
      // color-mix in oklab interpolates L linearly between two opaque colours.
      const plate = 0.14 * foreground + 0.86 * track;
      expect(plate - track).toBeGreaterThan(0.08);
    }
  });

  it("plate is the card on light, lifted by a shadow", async () => {
    const blocks = cssBlocks(
      await fs.readFile(path.join(process.cwd(), "src/styles/tokens.css"), "utf8"),
    );
    const light = blocks.find(
      (b) =>
        b.prelude.startsWith('[data-theme="light"],') && declarations(b).has("--control-raised"),
    );
    expect(light && declarations(light).get("--control-raised")).toBe("var(--card)");
    const lightTheme = blocks.find(
      (b) => b.prelude === '[data-theme="light"]' && declarations(b).has("--shadow-control-raised"),
    );
    expect(lightTheme && declarations(lightTheme).get("--shadow-control-raised")).toBe(
      "var(--shadow-sm)",
    );
  });
});

// TH-5 · Settings → Appearance (specs/themes.md §Where the settings live,
// AC2, AC4, AC5, AC7, AC10, AC11).

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "../../../components/ui/tooltip";
import {
  readLocalAppearance,
  resetAppearanceForTest,
  useAppearance,
} from "../../../lib/appearance";
import { accentProperties } from "../../../lib/theme-model";
import { resetZoomForTest, zoomIn } from "../../../lib/zoom";
import { COMMIT_PAUSE_MS } from "../appearance/slider-line";
import { AppearanceSection } from "./appearance-section";

/** The rows, by their titles, in document order. */
function rowTitles(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-appearance-row]")).map(
    (el) => el.dataset.appearanceRow ?? "",
  );
}

function renderSection() {
  return render(
    <TooltipProvider>
      <AppearanceSection />
    </TooltipProvider>,
  );
}

/** A minimal matchMedia: the system is dark unless `light` is set, and can flip. */
function stubSystem(initial: { dark: boolean }) {
  let dark = initial.dark;
  const listeners = new Set<() => void>();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("prefers-color-scheme: dark") ? dark : false;
    },
    media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  })) as unknown as typeof window.matchMedia;
  return {
    flip(next: { dark: boolean }) {
      dark = next.dark;
      for (const fn of listeners) fn();
    },
  };
}

const realMatchMedia = window.matchMedia;

beforeEach(() => {
  localStorage.clear();
  resetAppearanceForTest();
  resetZoomForTest({ enabled: () => false });
  // Radix Slider measures its track.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  resetAppearanceForTest();
  resetZoomForTest();
});

describe("AppearanceSection", () => {
  it("rows and order", () => {
    renderSection();
    expect(rowTitles()).toEqual([
      "Surface",
      "Tint",
      "Contrast",
      "Accent",
      "Font",
      "Density",
      // The spec's Radius and Tabs rows, under their existing titles.
      "Corner radius",
      "Module navigation",
    ]);
    // No retired rows (AC11): no Theme, Shade or text size.
    expect(screen.queryByRole("radiogroup", { name: "Theme" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Surface shade" })).toBeNull();
    expect(screen.queryByText(/text size/i)).toBeNull();
    // The surface choices, Match system, the ten tints, the three contrasts, the nine accents.
    const surface = screen.getByRole("radiogroup", { name: "Surface" });
    expect(
      within(surface)
        .getAllByRole("radio")
        .map((r) => r.id),
    ).toEqual(["surface-black", "surface-dark", "surface-light"]);
    expect(screen.getByRole("switch", { name: "Match system" })).toBeTruthy();
    const tints = within(screen.getByRole("radiogroup", { name: "Tint" })).getAllByRole("radio");
    expect(tints.map((t) => t.textContent)).toEqual([
      "Neutral",
      "Sand",
      "Rust",
      "Olive",
      "Forest",
      "Teal",
      "Slate",
      "Indigo",
      "Plum",
      "Custom",
    ]);
    const contrast = screen.getByRole("radiogroup", { name: "Contrast" });
    expect(
      within(contrast)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["Standard", "High", "Match system"]);
    const accents = within(screen.getByRole("radiogroup", { name: "Accent" })).getAllByRole(
      "radio",
    );
    expect(accents.map((a) => a.getAttribute("aria-label"))).toEqual([
      "Mono",
      "Blue",
      "Violet",
      "Pink",
      "Red",
      "Amber",
      "Green",
      "Teal",
      "Custom",
    ]);
    // In a browser there is no Zoom row (AC10).
    expect(screen.queryByText("Zoom")).toBeNull();
  });

  it("Custom reveals its sliders and starts from the preset it replaces", () => {
    renderSection();
    expect(screen.queryByRole("slider", { name: "Tint amount" })).toBeNull();
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Tint" })).getByText("Sand"));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Tint" })).getByText("Custom"));
    expect(screen.getByRole("slider", { name: "Tint hue" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Tint amount" })).toBeTruthy();
    expect(readLocalAppearance()).toMatchObject({ tint: "custom", tintHue: 70, tintAmount: 0.6 });
    expect(document.documentElement.style.getPropertyValue("--tint-h")).toBe("70");

    const accents = screen.getByRole("radiogroup", { name: "Accent" });
    fireEvent.click(within(accents).getByRole("radio", { name: "Violet" }));
    fireEvent.click(within(accents).getByRole("radio", { name: "Custom" }));
    expect(screen.getByRole("slider", { name: "Accent hue" })).toBeTruthy();
    expect(readLocalAppearance()).toMatchObject({ accent: "custom", accentHue: 295 });
  });

  it("a surface picked by hand turns Match system off", () => {
    stubSystem({ dark: true });
    renderSection();
    fireEvent.click(screen.getByRole("switch", { name: "Match system" }));
    expect(readLocalAppearance().matchSystem).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Black" }));
    expect(readLocalAppearance()).toMatchObject({ surface: "black", matchSystem: false });
    expect(document.documentElement.getAttribute("data-surface")).toBe("black");
  });

  it("picking the surface already shown also turns Match system off", () => {
    stubSystem({ dark: true });
    renderSection();
    fireEvent.click(screen.getByRole("switch", { name: "Match system" }));
    expect(screen.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(readLocalAppearance()).toMatchObject({ surface: "dark", matchSystem: false });
  });

  it("a slider re-tints live and pushes once after a pause in key steps", () => {
    rs.useFakeTimers();
    try {
      renderSection();
      fireEvent.click(within(screen.getByRole("radiogroup", { name: "Tint" })).getByText("Custom"));
      localStorage.removeItem("moduo.appearance.sync");
      const amount = screen.getByRole("slider", { name: "Tint amount" });
      const before = document.documentElement.style.getPropertyValue("--tint-c");
      fireEvent.keyDown(amount, { key: "ArrowRight" });
      fireEvent.keyDown(amount, { key: "ArrowRight" });
      // Applied at once, stored, not yet pushed.
      expect(document.documentElement.style.getPropertyValue("--tint-c")).not.toBe(before);
      expect(readLocalAppearance().tintAmount).toBeCloseTo(0.32);
      expect(localStorage.getItem("moduo.appearance.sync")).toBeNull();
      act(() => {
        rs.advanceTimersByTime(COMMIT_PAUSE_MS);
      });
      expect(localStorage.getItem("moduo.appearance.sync")).not.toBeNull();
      expect(amount.getAttribute("aria-valuetext")).toBe("53%");
    } finally {
      rs.useRealTimers();
    }
  });

  it("the tint row is one tab stop and arrows pick the next swatch", () => {
    renderSection();
    const tints = within(screen.getByRole("radiogroup", { name: "Tint" })).getAllByRole("radio");
    expect(tints.filter((t) => t.tabIndex === 0).map((t) => t.textContent)).toEqual(["Neutral"]);
    fireEvent.keyDown(tints[0] as HTMLElement, { key: "ArrowRight" });
    expect(readLocalAppearance().tint).toBe("sand");
    fireEvent.keyDown(tints[1] as HTMLElement, { key: "ArrowLeft" });
    fireEvent.keyDown(tints[0] as HTMLElement, { key: "ArrowLeft" });
    expect(readLocalAppearance().tint).toBe("custom");
  });

  it("the surface swatch shows the effective surface when the system flips", () => {
    const system = stubSystem({ dark: true });
    renderSection();
    fireEvent.click(screen.getByRole("switch", { name: "Match system" }));
    expect(screen.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true");
    act(() => system.flip({ dark: false }));
    expect(screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true");
    // Match system stays on; nothing stored changed.
    expect(readLocalAppearance()).toMatchObject({ surface: "dark", matchSystem: true });
    expect(screen.getByRole("switch", { name: "Match system" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("previews a dark surface inside a Light page as dark (scoped swatch)", () => {
    renderSection();
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    const swatch = document.querySelector<HTMLElement>('[data-surface="black"]');
    expect(swatch?.getAttribute("data-theme")).toBe("dark");
    // The accent is set inline so Light's descendant accent blocks can't reach it.
    expect(swatch?.style.getPropertyValue("--accent-l")).toBe(
      accentProperties("dark", null)["--accent-l"],
    );
  });

  it("every reader shares one appearance (the toaster follows a Settings pick)", () => {
    function Probe() {
      return <output data-testid="probe">{useAppearance().effective.theme}</output>;
    }
    render(
      <TooltipProvider>
        <AppearanceSection />
        <Probe />
      </TooltipProvider>,
    );
    expect(screen.getByTestId("probe").textContent).toBe("dark");
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(screen.getByTestId("probe").textContent).toBe("light");
  });

  it("contrast picks are stored", () => {
    renderSection();
    fireEvent.click(screen.getByRole("radio", { name: "High" }));
    expect(readLocalAppearance().contrast).toBe("high");
    expect(document.documentElement.getAttribute("data-contrast")).toBe("high");
  });

  it("the Zoom row shows on desktop, with Reset only off 100%", async () => {
    resetZoomForTest({ enabled: () => true, apply: async () => {}, storage: () => null });
    renderSection();
    expect(rowTitles().at(-1)).toBe("Zoom");
    expect(screen.getByText("100%")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    await act(async () => {
      await zoomIn();
    });
    expect(screen.getByText("110%")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset" })).toBeTruthy();
  });
});

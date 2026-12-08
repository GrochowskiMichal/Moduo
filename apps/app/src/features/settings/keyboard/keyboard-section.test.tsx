// MV4-12b: Settings → Keyboard (#settings-keys, specs/mail-v4.md §14, AC63, AC72): the
// four presets, "Applies to every module's keys.", Mail's keys under the chosen preset,
// the closing line; the choice is the person's preference (synced with Preferences); the
// section exists only with Mail v4 on.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { pinPlatform } from "@/features/email/testing/platform";
import { MAIL_V4_KEY } from "@/features/email/v4/flag";
import { currentPreferences, readLocalPreferences, updatePreferences } from "@/lib/preferences";

import { dispatchOpenSettings } from "../settings-events";
import { SettingsModal } from "../settings-modal";
import { KeyboardSection } from "./keyboard-section";

let unpin = () => {};
beforeAll(() => {
  unpin = pinPlatform("MacIntel");
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterAll(() => unpin());
afterEach(() => {
  act(() => void updatePreferences({ keyPreset: "moduo" }));
  cleanup();
  window.localStorage.removeItem(MAIL_V4_KEY);
});

/** The key caps beside one of Mail's actions in the section's list. */
function capsBeside(label: string): string[] {
  const dd = screen.getAllByText(label, { selector: "dd" })[0]!;
  return [...(dd.previousElementSibling?.querySelectorAll("kbd") ?? [])].map(
    (k) => k.textContent ?? "",
  );
}

describe("Settings → Keyboard (#settings-keys)", () => {
  it("draws the preset, its line, Mail's keys and the closing line", () => {
    render(<KeyboardSection />);
    screen.getByRole("heading", { name: "Keyboard" });
    screen.getByText("Applies to every module's keys.");
    const preset = screen.getByRole("radiogroup", { name: "Preset" });
    expect(
      within(preset)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["Moduo", "Superhuman / Gmail", "Spark", "Apple Mail"]);
    expect(within(preset).getByRole("radio", { name: "Moduo" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    screen.getByText("Mail");
    expect(capsBeside("Snooze")).toEqual(["s"]);
    screen.getByText("Changing single keys comes later, for the whole app.");
  });

  it("choosing a preset keeps it as the person's preference and lists Mail's keys under it", () => {
    render(<KeyboardSection />);
    fireEvent.click(screen.getByRole("radio", { name: "Superhuman / Gmail" }));
    expect(currentPreferences().keyPreset).toBe("superhuman");
    // The local mirror the synced Preferences domain first-paints from.
    expect(readLocalPreferences().keyPreset).toBe("superhuman");
    expect(capsBeside("Snooze")).toEqual(["h"]);
    fireEvent.click(screen.getByRole("radio", { name: "Spark" }));
    expect(capsBeside("Reply")).toEqual(["⇧R"]);
    expect(capsBeside("Reply all")).toEqual(["r"]);
  });

  it("reads a preset this build doesn't know as Moduo", () => {
    act(() => void updatePreferences({ keyPreset: "vim" }));
    render(<KeyboardSection />);
    expect(screen.getByRole("radio", { name: "Moduo" }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("the Settings nav (AC72)", () => {
  it("lists Keyboard with Mail v4 on, and neither lists nor opens it with the flag off", async () => {
    window.localStorage.setItem(MAIL_V4_KEY, "1");
    const on = render(<SettingsModal />);
    act(() => dispatchOpenSettings({ section: "keyboard" }));
    expect(screen.getByRole("tab", { name: "Keyboard" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    on.unmount();
    window.localStorage.removeItem(MAIL_V4_KEY);
    render(<SettingsModal />);
    act(() => dispatchOpenSettings({ section: "keyboard" }));
    expect(screen.queryByRole("tab", { name: "Keyboard" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Appearance" }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });
});

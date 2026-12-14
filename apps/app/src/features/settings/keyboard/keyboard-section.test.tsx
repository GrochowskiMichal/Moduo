// SN-2 (AC6, AC38, frame #keys-settings): Settings → Keyboard. The preset (MV4-12b) on the
// title's row, "Show keyboard hints", Find, every movable command grouped as Settings groups
// them, Fixed keys locked; click a key, press new ones; a clash shows before it saves, with
// Replace; reserved keys are refused with the reason; Reset and Reset all. Every choice is
// the person's preference (synced with Preferences). No longer behind Mail v4.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { pinPlatform } from "@/features/email/testing/platform";
import { MAIL_V4_KEY } from "@/features/email/v4/flag";
import { KEY_HINTS_ATTRIBUTE } from "@/lib/keymap/hints";
import {
  activeKeyMap,
  applyKeyPreset,
  resetKeymapForTest,
  setKeymapModules,
} from "@/lib/keymap/layers";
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
  act(() => {
    updatePreferences({ keyPreset: "moduo", keymap: { version: 1, bindings: {} }, keyHints: true });
    resetKeymapForTest();
  });
  document.documentElement.removeAttribute(KEY_HINTS_ATTRIBUTE);
  cleanup();
  window.localStorage.removeItem(MAIL_V4_KEY);
});

const ALL = ["home", "notes", "tasks", "calendar", "email", "contacts", "chat"];

function setup() {
  act(() => setKeymapModules(ALL));
  render(<KeyboardSection />);
}

/** A row by its label inside a group. */
function row(group: string, label: string): HTMLElement {
  const section = screen.getByRole("region", { name: group });
  const rows = within(section)
    .getAllByText(label, { exact: true })
    .map((el) => el.closest<HTMLElement>("[data-key-row]"))
    .filter((el): el is HTMLElement => !!el);
  if (!rows[0]) throw new Error(`no row ${label} in ${group}`);
  return rows[0];
}

const caps = (el: HTMLElement) => [...el.querySelectorAll("kbd")].map((k) => k.textContent);

/** Click a row's keys and press a key. */
function record(group: string, label: string, init: KeyboardEventInit) {
  fireEvent.click(
    within(row(group, label)).getByRole("button", { name: `Change the keys for ${label}` }),
  );
  const box = screen.getByRole("button", { name: `Press new keys for ${label}` });
  fireEvent.keyDown(box, init);
}

describe("Settings → Keyboard (#keys-settings)", () => {
  it("draws the preset, the hints switch, Find, the groups and the Fixed keys", () => {
    setup();
    screen.getByRole("heading", { name: "Keyboard" });
    const preset = screen.getByRole("radiogroup", { name: "Preset" });
    expect(
      within(preset)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["Moduo", "Superhuman / Gmail", "Spark", "Apple Mail"]);
    expect(
      screen.getByRole("switch", { name: "Show keyboard hints" }).getAttribute("aria-checked"),
    ).toBe("true");
    screen.getByText("In Search and New, menus and tooltips");
    screen.getByPlaceholderText("Find a command or a key");
    const titles = screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));
    expect(titles.slice(0, 3)).toEqual(["General", "Search and New", "Go to"]);
    expect(titles.at(-1)).toBe("Fixed");
    expect(caps(row("Go to", "Tasks"))).toEqual(["⌘3"]);
    expect(caps(row("Search and New", "Command palette"))).toEqual(["⌘K"]);
    // Fixed keys are locked: no button to change them.
    const esc = row("Fixed", "Close, go back");
    expect(caps(esc)).toEqual(["Esc"]);
    expect(within(esc).queryByRole("button")).toBeNull();
    within(esc).getByLabelText("Fixed");
    // "Keys from any app" is Moduo for Mac's (SN-N5): not here.
    expect(screen.queryByText(/from any app/i)).toBeNull();
  });

  it("rebind, clash, reset, hints switch", () => {
    setup();
    // Rebind: Go to Tasks takes ⌘J, says "yours" with Reset, and saves for the person.
    record("Go to", "Tasks", { key: "j", code: "KeyJ", metaKey: true });
    expect(caps(row("Go to", "Tasks"))).toEqual(["⌘J"]);
    expect(row("Go to", "Tasks").textContent).toContain("yours");
    // The keyboard stays on the row it changed.
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Change the keys for Tasks");
    expect(currentPreferences().keymap.bindings).toEqual({ "go.tasks": ["Mod+J"] });
    expect(readLocalPreferences().keymap.bindings).toEqual({ "go.tasks": ["Mod+J"] });
    // The app's ⌘ slot for Tasks follows at once (AC39).
    expect(activeKeyMap()?.["module-3"]).toEqual(["Mod+J"]);

    // A clash shows before it saves: ⌘⇧K is Quick capture's.
    record("Search and New", "Command palette", {
      key: "K",
      code: "KeyK",
      metaKey: true,
      shiftKey: true,
    });
    screen.getByText("⌘⇧K already opens “Quick capture”. Replace it, or press other keys.");
    expect(currentPreferences().keymap.bindings).toEqual({ "go.tasks": ["Mod+J"] });
    // Replace moves it; Quick capture says "No key".
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(caps(row("Search and New", "Command palette"))).toEqual(["⌘⇧K"]);
    within(row("Search and New", "Quick capture")).getByText("No key");
    expect(currentPreferences().keymap.bindings).toEqual({
      "go.tasks": ["Mod+J"],
      capture: [],
      palette: ["Mod+Shift+K"],
    });

    // A reserved key is refused with its reason, and nothing saves.
    record("General", "Keyboard shortcuts", { key: "w", code: "KeyW", metaKey: true });
    screen.getByText("⌘W closes the window. Press other keys.");
    // Esc stops listening without saving.
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Press new keys for Keyboard shortcuts" }),
      {
        key: "Escape",
        code: "Escape",
      },
    );
    expect(caps(row("General", "Keyboard shortcuts"))).toEqual(["?"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Change the keys for Keyboard shortcuts",
    );
    expect(screen.queryByText(/Press other keys/)).toBeNull();

    // Reset puts one key back; Reset all the rest.
    fireEvent.click(within(row("Go to", "Tasks")).getByRole("button", { name: "Reset" }));
    expect(caps(row("Go to", "Tasks"))).toEqual(["⌘3"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Change the keys for Tasks");
    fireEvent.click(screen.getByRole("button", { name: "Reset all keys" }));
    expect(currentPreferences().keymap.bindings).toEqual({});
    expect(document.activeElement).toBe(screen.getByPlaceholderText("Find a command or a key"));
    expect(caps(row("Search and New", "Quick capture"))).toEqual(["⌘⇧K"]);
    expect(screen.getByRole("button", { name: "Reset all keys" }).hasAttribute("disabled")).toBe(
      true,
    );

    // The hints switch: off for the person, and the page's key hints go.
    fireEvent.click(screen.getByRole("switch", { name: "Show keyboard hints" }));
    expect(currentPreferences().keyHints).toBe(false);
    expect(readLocalPreferences().keyHints).toBe(false);
  });

  it("while listening, the app's own keys are recorded, not run", () => {
    setup();
    let ran = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "k") ran = true;
    };
    document.addEventListener("keydown", onKey);
    try {
      record("General", "Keyboard shortcuts", { key: "k", code: "KeyK", metaKey: true });
    } finally {
      document.removeEventListener("keydown", onKey);
    }
    expect(ran).toBe(false);
    screen.getByText("⌘K already opens “Command palette”. Replace it, or press other keys.");
  });

  it("Esc on Replace stops listening without closing Settings; Tab out of the row stops it too", () => {
    setup();
    let reachedDocument = false;
    const onKey = () => {
      reachedDocument = true;
    };
    document.addEventListener("keydown", onKey, true);
    try {
      record("General", "Keyboard shortcuts", { key: "k", code: "KeyK", metaKey: true });
      const replace = screen.getByRole("button", { name: "Replace" });
      replace.focus();
      fireEvent.keyDown(replace, { key: "Escape", code: "Escape" });
    } finally {
      document.removeEventListener("keydown", onKey, true);
    }
    expect(reachedDocument).toBe(false);
    expect(screen.queryByRole("button", { name: "Replace" })).toBeNull();
    // Tab from the box to the next row's keys: the row stops listening.
    record("General", "Keyboard shortcuts", { key: "k", code: "KeyK", metaKey: true });
    const box = screen.getByRole("button", { name: "Press new keys for Keyboard shortcuts" });
    const next = within(row("General", "Switch the panel's view")).getByRole("button");
    fireEvent.focusOut(box, { relatedTarget: next });
    expect(screen.queryByRole("button", { name: /^Press new keys/ })).toBeNull();
    // Focus went on with Tab: it isn't pulled back to the row.
    expect(document.activeElement?.getAttribute("aria-label")).not.toBe(
      "Change the keys for Keyboard shortcuts",
    );
  });

  it("lists the preset's keys", async () => {
    setup();
    await act(async () => {
      applyKeyPreset("spark");
      await import("@/lib/hotkeys/presets");
    });
    expect(caps(row("Email", "Reply"))).toEqual(["⇧R"]);
  });

  it("finds a command by name or by key", () => {
    setup();
    const find = screen.getByPlaceholderText("Find a command or a key");
    fireEvent.change(find, { target: { value: "palette" } });
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Search and New",
    ]);
    fireEvent.change(find, { target: { value: "⌘3" } });
    within(screen.getByRole("region", { name: "Go to" })).getByText("Tasks");
    fireEvent.change(find, { target: { value: "zzz" } });
    screen.getByText("No command or key matches “zzz”.");
  });

  it("keeps the preset as the person's preference", () => {
    setup();
    fireEvent.click(screen.getByRole("radio", { name: "Superhuman / Gmail" }));
    expect(currentPreferences().keyPreset).toBe("superhuman");
    expect(readLocalPreferences().keyPreset).toBe("superhuman");
  });

  it("reads a preset this build doesn't know as Moduo", () => {
    act(() => void updatePreferences({ keyPreset: "vim" }));
    setup();
    expect(screen.getByRole("radio", { name: "Moduo" }).getAttribute("aria-checked")).toBe("true");
  });

  it("lists Mail v4's keys only with Mail v4 on", () => {
    setup();
    expect(screen.queryByText("Invite: Maybe")).toBeNull();
    cleanup();
    window.localStorage.setItem(MAIL_V4_KEY, "1");
    setup();
    expect(screen.getByRole("region", { name: "Email" }).textContent).toContain("Invite: Maybe");
  });
});

describe("the Settings nav (SN-2)", () => {
  it("lists and opens Keyboard for everyone, Mail v4 or not", () => {
    render(<SettingsModal />);
    act(() => dispatchOpenSettings({ section: "keyboard" }));
    expect(screen.getByRole("tab", { name: "Keyboard" }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });
});

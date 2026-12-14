// SN-1 (AC37, frame #keys-sheet): the ? sheet is generated from the one key table. It
// lists the keys that work now (a preset's where it moved one), grouped as Settings
// groups them, and no key that isn't bound here (CV22-7).

import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { MAIL_V4_KEY } from "../../features/email/v4/flag";
import { SETTINGS_OPEN_EVENT } from "../../features/settings/settings-events";
import { setKeyMap } from "../../lib/hotkeys/preset";
import { resetKeymapForTest, setBindings, setKeymapModules } from "../../lib/keymap/layers";
import { updatePreferences } from "../../lib/preferences";
import { resetZoomForTest } from "../../lib/zoom";
import { dispatchOpenShortcuts, GlobalShortcutsDialog } from "./global-shortcuts-dialog";

beforeEach(() => {
  Object.defineProperty(window.navigator, "platform", { value: "MacIntel", configurable: true });
});
afterEach(() => {
  cleanup();
  // Drop the own property so the prototype's real `platform` shows through again.
  Reflect.deleteProperty(window.navigator, "platform");
  resetZoomForTest();
  setKeyMap(null);
  resetKeymapForTest();
  updatePreferences({ keyPreset: "moduo" });
  window.localStorage.removeItem(MAIL_V4_KEY);
  window.history.pushState({}, "", "/");
});

function openOn(path: string, modules?: readonly string[]) {
  window.history.pushState({}, "", path);
  render(<GlobalShortcutsDialog modules={modules} />);
  act(() => {
    dispatchOpenShortcuts();
  });
}

/** The keys a row shows, by its label inside a group. */
function keysOf(group: string, label: string): string | null | undefined {
  const section = screen.getByRole("region", { name: group });
  // A "yours" mark sits inside the label's cell, so match the cell's own text.
  return within(section).getByText(
    (_, el) => el?.tagName === "DT" && el.firstChild?.textContent === label,
  ).nextElementSibling?.textContent;
}

const groupTitles = () =>
  screen.getAllByRole("region").map((r) => r.getAttribute("aria-label") ?? "");

describe("the ? sheet", () => {
  it("the sheet lists the effective keys", () => {
    // A preset moved Search tasks to ⌘F: the sheet shows ⌘F, never the / it replaced.
    setKeyMap({ "tasks.search": ["Mod+F"] });
    openOn("/tasks");

    expect(groupTitles()).toEqual(["Search and New", "Go to", "Tasks", "General"]);
    expect(keysOf("Tasks", "Search tasks")).toBe("⌘F");
    expect(keysOf("Search and New", "Command palette")).toBe("⌘K");
    expect(keysOf("General", "Settings")).toBe("⌘,");
    expect(keysOf("General", "Keyboard shortcuts")).toBe("?");
    // The capture's ⌘1–⌘7 read as one range.
    expect(keysOf("Search and New", "Switch the capture's type")).toBe("⌘1–⌘7");
    // Only the module you're in: no Chat or Email rows on Tasks.
    expect(screen.queryByText("Next unread")).toBeNull();
  });

  it("numbers Go to by the modules you may use", () => {
    openOn("/notes", ["home", "notes", "tasks", "email", "contacts", "chat"]);
    expect(keysOf("Go to", "Home")).toBe("⌘1");
    expect(keysOf("Go to", "Email")).toBe("⌘4");
    expect(keysOf("Go to", "Chat")).toBe("⌘6");
    const goTo = screen.getByRole("region", { name: "Go to" });
    expect(within(goTo).queryByText("Calendar")).toBeNull();
    // Notes binds no keys of its own: no Notes group.
    expect(groupTitles()).toEqual(["Search and New", "Go to", "General"]);
  });

  it("lists Chat's table keys and the keys its elements bind (chat v2 §16)", () => {
    openOn("/chat");
    expect(keysOf("Chat", "Next unread")).toBe("⌥⇧↓");
    expect(keysOf("Chat", "Previous conversation")).toBe("⌥↑");
    expect(keysOf("Chat", "Later")).toBe("H");
    // Catch up's keys sit under their own heading, after the conversation's.
    const chatText = screen.getByRole("region", { name: "Chat" }).textContent ?? "";
    expect(chatText.indexOf("Mark read and go to the newest")).toBeLessThan(
      chatText.indexOf("Catch up"),
    );
    expect(chatText.indexOf("Catch up")).toBeLessThan(chatText.indexOf("Leave Catch up"));
    const chat = screen.getByRole("region", { name: "Chat" });
    // "Anywhere in Chat" keys continue the conversation's rows, without a heading.
    expect(chat.textContent).not.toContain("Anywhere in Chat");
    for (const scope of ["The composer", "A message", "The chain panel"])
      expect(chat.textContent).toContain(scope);
    expect(
      screen.getByText("Edit your last message (empty box)").nextElementSibling?.textContent,
    ).toBe("↑");
    expect(chat.textContent).toContain("Mark unread from here");
    // The element keys follow the conversation's rows; Catch up's place comes last.
    // ("Next item" is Catch up's first row; "Catch up" also ends Step back's label.)
    expect(chatText.indexOf("New conversation here")).toBeLessThan(chatText.indexOf("Next item"));
    expect(chatText.indexOf("The chain panel")).toBeLessThan(chatText.indexOf("Next item"));
    // Call 29: no middle dot in the sheet.
    expect(document.body.textContent).not.toContain("·");
  });

  it("shows Calendar's own section on Calendar", () => {
    openOn("/calendar");
    expect(screen.getByRole("region", { name: "Calendar" }).textContent).toContain("The grid");
    // In the module's place: before General.
    expect(groupTitles()).toEqual(["Search and New", "Go to", "Calendar", "General"]);
  });

  it("opens Settings → Keyboard once the sheet has closed, for everyone (SN-2)", async () => {
    // Mail v4 off: Settings → Keyboard is no longer Mail's.
    const opened: unknown[] = [];
    const onOpen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(SETTINGS_OPEN_EVENT, onOpen);
    try {
      openOn("/tasks");
      fireEvent.click(screen.getByRole("button", { name: "Change in Settings → Keyboard" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(opened).toEqual([{ section: "keyboard" }]));
    } finally {
      window.removeEventListener(SETTINGS_OPEN_EVENT, onOpen);
    }
  });

  it("marks a changed key yours and names the preset with the count (frame #keys-sheet)", () => {
    act(() => {
      setKeymapModules(["home", "notes", "tasks", "calendar", "email", "contacts", "chat"]);
      setBindings({ "go.tasks": ["Mod+T"] });
    });
    openOn("/tasks");
    expect(screen.getByText("Preset: Moduo, 1 key changed")).toBeTruthy();
    const goTo = screen.getByRole("region", { name: "Go to" });
    const tasks = within(goTo).getByText("Tasks");
    expect(tasks.textContent).toBe("Tasksyours");
    expect(tasks.nextElementSibling?.textContent).toBe("⌘T");
    // Calendar keeps its number: ⌘3 is simply free now.
    expect(within(goTo).getByText("Calendar").nextElementSibling?.textContent).toBe("⌘4");
    expect(within(goTo).getByText("Home").textContent).toBe("Home");
  });

  it("says the preset alone when no key changed", () => {
    act(() => void updatePreferences({ keyPreset: "spark" }));
    openOn("/tasks");
    expect(screen.getByText("Preset: Spark")).toBeTruthy();
  });

  it("lists the zoom and full screen keys only in the desktop app (themes call 25)", () => {
    resetZoomForTest({ enabled: () => false, storage: () => null });
    openOn("/tasks");
    expect(screen.queryByText("Zoom in")).toBeNull();
    expect(screen.queryByText("Toggle full screen")).toBeNull();
    cleanup();

    resetZoomForTest({ enabled: () => true, apply: async () => {}, storage: () => null });
    openOn("/tasks");
    expect(keysOf("General", "Zoom in")).toBe("⌘+");
    expect(keysOf("General", "Zoom out")).toBe("⌘−");
    expect(keysOf("General", "Actual size")).toBe("⌘0");
    expect(keysOf("General", "Toggle full screen")).toBe("⌃⌘F");
  });
});

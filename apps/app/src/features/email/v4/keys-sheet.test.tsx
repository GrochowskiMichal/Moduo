// MV4-12b: Mail's ? sheet in Mail v4 (#keys-sheet, specs/mail-v4.md §14, AC63, AC68):
// "Mail's keys", the preset's name, the frame's groups, the link to Settings → Keyboard,
// the keys under another preset, Windows' words, and every key of §16's table listed.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { setKeyMap } from "@/lib/hotkeys/preset";
import { presetMap } from "@/lib/hotkeys/presets";
import { updatePreferences } from "@/lib/preferences";

import { SETTINGS_OPEN_EVENT, type SettingsOpenDetail } from "../../settings/settings-events";
import { pinPlatform } from "../testing/platform";
import { MailLegendDialog } from "../ui/mail-legend-dialog";
import { MAIL_V4_KEY } from "./flag";
import { keyAria, keyText } from "./keys-platform";
import { MailKeysSheet } from "./keys-sheet";
import { mailKeyGroups } from "./keys-sheet-model";
import { V4ReaderToolbar } from "./reader-toolbar";

let unpin = () => {};
beforeAll(() => {
  unpin = pinPlatform("MacIntel");
});
afterAll(() => unpin());
afterEach(() => {
  act(() => {
    updatePreferences({ keyPreset: "moduo" });
    setKeyMap(null);
  });
  cleanup();
  window.localStorage.removeItem(MAIL_V4_KEY);
});

const GROUPS = [
  "Triage",
  "Reply",
  "Write",
  "Make work",
  "Move and find",
  "Go to",
  "Panel",
  "App",
  "In the composer (type)",
];

/** The key caps beside a label in one group. */
function capsOf(group: string, label: string): string[] {
  const g = mailKeyGroups("moduo", true).find((x) => x.title === group);
  return g?.rows.find((r) => r.label === label)?.keys ?? [];
}

const rowKeys = (preset: string, label: string, mac = true) =>
  mailKeyGroups(preset, mac)
    .flatMap((g) => g.rows)
    .find((r) => r.label === label)?.keys;

describe("Mail's ? sheet (#keys-sheet)", () => {
  it("says Mail's keys and Preset: Moduo, in the frame's groups", () => {
    render(<MailKeysSheet open onOpenChange={() => {}} />);
    const sheet = screen.getByRole("dialog", { name: "Mail's keys" });
    within(sheet).getByText("Preset: Moduo");
    const titles = within(sheet)
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(titles).toEqual(GROUPS);
    expect(capsOf("Triage", "Done")).toEqual(["e"]);
    expect(capsOf("Go to", "Set aside")).toEqual(["g h"]);
    expect(capsOf("Write", "Send & Done")).toEqual(["⌘⇧↵"]);
  });

  it("Change in Settings → Keyboard opens Settings on Keyboard and closes the sheet", () => {
    let opened: SettingsOpenDetail | null = null;
    const seen = (e: Event) => {
      opened = (e as CustomEvent<SettingsOpenDetail>).detail;
    };
    window.addEventListener(SETTINGS_OPEN_EVENT, seen);
    let open = true;
    render(
      <MailKeysSheet
        open
        onOpenChange={(o) => {
          open = o;
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Change in Settings → Keyboard/ }));
    window.removeEventListener(SETTINGS_OPEN_EVENT, seen);
    expect(opened).toEqual({ section: "keyboard" });
    expect(open).toBe(false);
  });

  it("reads the person's preset: its name and its keys", () => {
    act(() => updatePreferences({ keyPreset: "superhuman" }));
    render(<MailKeysSheet open onOpenChange={() => {}} />);
    screen.getByText("Preset: Superhuman / Gmail");
    expect(rowKeys("superhuman", "Snooze")).toEqual(["h"]);
    expect(rowKeys("superhuman", "Pin")).toEqual(["s"]);
    expect(rowKeys("spark", "Reply")).toEqual(["⇧R"]);
    expect(rowKeys("spark", "Next / previous")).toEqual(["→ / ←"]);
    expect(rowKeys("apple", "Done")).toEqual(["⌃⌘A"]);
    // Apple Mail has no z: one Undo row, ⌘Z.
    expect(
      mailKeyGroups("apple", true)
        .find((g) => g.title === "App")
        ?.rows.filter((r) => r.label === "Undo")
        .map((r) => r.keys),
    ).toEqual([["⌘Z"]]);
  });

  it("lists Undo once, both its keys on the one row (D5)", () => {
    const undo = mailKeyGroups("moduo", true)
      .find((g) => g.title === "App")
      ?.rows.filter((r) => r.label === "Undo");
    expect(undo?.map((r) => r.keys)).toEqual([["z", "⌘Z"]]);
  });

  it("reads Ctrl, Alt and Shift on Windows, under a preset too", () => {
    expect(rowKeys("moduo", "Set aside", false)).toEqual(["Shift+S"]);
    expect(rowKeys("moduo", "Contact, Today, Task, Details, Note", false)).toEqual(["Alt+1–Alt+5"]);
    expect(rowKeys("apple", "Reply all", false)).toEqual(["Ctrl+Shift+R"]);
    // Apple's ⌃⌘A exists only on a Mac: Windows keeps e.
    expect(rowKeys("apple", "Done", false)).toEqual(["e"]);
    const all = mailKeyGroups("spark", false).flatMap((g) => g.rows.flatMap((r) => r.keys));
    expect(all.filter((k) => /[⌘⌥⇧⌃]/.test(k))).toEqual([]);
  });

  it("lists every key of §16's table (AC68)", () => {
    // §16 as the spec writes it (Mac glyphs), not as the registry has it.
    const TABLE = [
      "j",
      "k",
      "↵",
      "e",
      "⇧E",
      "s",
      "⇧S",
      "p",
      "w",
      "t",
      "n",
      "l",
      "@",
      "r",
      "a",
      "f",
      "c",
      "⌘N",
      "x",
      "[",
      "]",
      "z",
      "⌘Z",
      "⌘↵",
      "⌘⇧↵",
      "⌘⇧L",
      "⌘⇧D",
      ";;",
      "⌘;",
      "/book",
      "⇧C",
      "⇧D",
      "⌘P",
      "y",
      "⇧Y",
      "⇧N",
      "⌥1–⌥5",
      "⌥0",
      "g h",
      "g r",
      "/",
      "?",
      "Esc",
      // "Today's other keys stay".
      "m",
      "u",
      "o",
      "#",
      "⌫",
      "⇧J",
      "⇧K",
      "⌘A",
      "F6",
      "g i",
      "g f",
      "g s",
      "g a",
      "g t",
      "g d",
    ];
    const listed = new Set<string>(
      mailKeyGroups("moduo", true).flatMap((g) =>
        g.rows.flatMap((r) => r.keys.flatMap((k) => k.split(" / "))),
      ),
    );
    expect(TABLE.filter((k) => !listed.has(k))).toEqual([]);
  });

  it("is the ? sheet with Mail v4 on, its own chunk, and today's sheet with it off (AC72)", async () => {
    window.localStorage.setItem(MAIL_V4_KEY, "1");
    const v4 = render(<MailLegendDialog open onOpenChange={() => {}} />);
    await screen.findByText("Preset: Moduo");
    v4.unmount();
    window.localStorage.removeItem(MAIL_V4_KEY);
    render(<MailLegendDialog open onOpenChange={() => {}} />);
    screen.getByRole("dialog", { name: "Mail keys" });
    expect(screen.queryByText(/Preset:/)).toBeNull();
  });
});

describe("Mail's own key hints under a preset", () => {
  it("name the preset's key for a key it moved, and leave the others", () => {
    expect(keyText("s", true)).toBe("s");
    act(() => setKeyMap(presetMap("superhuman")));
    expect(keyText("s", true)).toBe("h");
    expect(keyText("p", true)).toBe("s");
    expect(keyText("e", true)).toBe("e");
    expect(keyText("⌘↵", true)).toBe("⌘↵");
    act(() => setKeyMap(presetMap("apple")));
    expect(keyText("e", true)).toBe("⌃⌘A");
    expect(keyText("e", false)).toBe("e");
    expect(keyText("a", false)).toBe("Ctrl+Shift+R");
  });

  it("aria-keyshortcuts names the same key as the hint, in ARIA's words", () => {
    expect(keyAria("⇧S", true)).toBe("Shift+S");
    expect(keyAria("⌘↵", true)).toBe("Meta+Enter");
    expect(keyAria("⌘↵", false)).toBe("Control+Enter");
    act(() => setKeyMap(presetMap("superhuman")));
    expect(keyAria("s", true)).toBe("h");
    expect(keyAria("e", true)).toBe("e");
    act(() => setKeyMap(presetMap("apple")));
    expect(keyAria("e", true)).toBe("Control+Meta+A");
    // Off a Mac a preset's key reads in words ("Ctrl+⇧R"), never letter by letter.
    expect(keyText("a", false)).toBe("Ctrl+Shift+R");
    expect(keyAria("a", false)).toBe("Control+Shift+R");
    expect(keyAria("Esc", false)).toBe("Escape");
    // The reader's toolbar reads it too: Snooze under Superhuman is h, not s.
    act(() => setKeyMap(presetMap("superhuman")));
    render(
      <TooltipProvider>
        <V4ReaderToolbar
          back={null}
          position={null}
          onAction={() => {}}
          menu={{ sender: null, pinned: false, unread: false, muted: false }}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Snooze" }).getAttribute("aria-keyshortcuts")).toBe(
      "h",
    );
  });
});

// SN-2 (AC38): a taken key reports its owner, a reserved key is refused with its reason,
// and Replace moves the key and unbinds the other command.

import { describe, expect, it } from "@rstest/core";
import type { HotkeyChord as Hotkey } from "@tanstack/hotkeys";

import { conflictsFor, reservedKeys } from "./conflicts";
import { commandKeys, type KeymapLayers, TABLE_MODULES, takeKey } from "./effective";
import { COMMANDS } from "./table";

const base: KeymapLayers = { preset: null, bindings: {}, modules: TABLE_MODULES };
const mac = { layers: base, isMac: true };

describe("conflictsFor", () => {
  it("clash, reserved, replace", () => {
    // ⌘⇧K already opens Quick capture.
    const clash = conflictsFor("palette", "Mod+Shift+K", mac);
    expect(clash).toEqual({
      kind: "clash",
      owners: ["capture"],
      reason: "⌘⇧K already opens “Quick capture”.",
    });
    // ⌘W is refused with its reason, on Windows in its words.
    expect(conflictsFor("palette", "Mod+W", mac)).toEqual({
      kind: "reserved",
      reason: "⌘W closes the window.",
    });
    expect(conflictsFor("palette", "Mod+W", { layers: base, isMac: false })).toEqual({
      kind: "reserved",
      reason: "Ctrl W closes the window.",
    });
    // Esc and ↵ are fixed for everyone.
    expect(conflictsFor("help", "Escape", mac)?.kind).toBe("reserved");
    expect(conflictsFor("help", "Enter", mac)?.kind).toBe("reserved");
    // The browser keeps ⌘T: refused on the web only.
    expect(conflictsFor("go.tasks", "Mod+T", mac)).toBeNull();
    expect(conflictsFor("go.tasks", "Mod+T", { ...mac, web: true })).toEqual({
      kind: "reserved",
      reason: "⌘T opens a tab in the browser.",
    });

    // Replace: the key moves, the other command has none left ("No key").
    const next = takeKey({}, "palette", "Mod+Shift+K", ["capture"], base);
    expect(next).toEqual({ capture: [], palette: ["Mod+Shift+K"] });
    const after = { ...base, bindings: next };
    expect(commandKeys("capture", after)).toEqual([]);
    expect(commandKeys("palette", after)).toEqual(["Mod+Shift+K"]);
    expect(conflictsFor("help", "Mod+Shift+K", { layers: after, isMac: true })?.kind).toBe("clash");
    // The old key is free again.
    expect(conflictsFor("help", "Mod+K", { layers: after, isMac: true })).toBeNull();
  });

  it("Replace keeps the other command's other keys", () => {
    // New item has ⌘N and ⌥N: taking ⌥N leaves it ⌘N.
    const next = takeKey({}, "palette", "Alt+N", ["new-item"], base);
    expect(next["new-item"]).toEqual(["Mod+N"]);
  });

  it("a Go to key is a clash: the module's number is taken", () => {
    const clash = conflictsFor("palette", "Mod+3", mac);
    expect(clash).toEqual({
      kind: "clash",
      owners: ["go.tasks"],
      reason: "⌘3 already opens “Go to Tasks”.",
    });
    const next = takeKey({}, "palette", "Mod+3", ["go.tasks"], base);
    expect(next["go.tasks"]).toEqual([]);
  });

  it("checks the registry's rules: same scope, an undeclared shadow, a chord's first key", () => {
    // Same scope: E archives in Email.
    expect(conflictsFor("email.pin", "E", mac)).toEqual({
      kind: "clash",
      owners: ["email.archive"],
      reason: "E already runs “Done” in Email.",
    });
    // A wider scope's key under a narrower one: ? opens the sheet; Email's ? overrides it
    // on purpose, but a person's ? for Archive would hide the sheet without saying so.
    expect(conflictsFor("email.archive", "Shift+/" as string as Hotkey, mac)?.kind).toBe("clash");
    // G starts Email's g chords.
    const g = conflictsFor("email.pin", "G", mac);
    expect(g?.kind).toBe("clash");
    expect(g?.kind === "clash" && g.owners).toContain("email.go-inbox");
    // Different modules don't clash: E in Calendar is free of Email's E.
    expect(
      conflictsFor("calendar.today", "E", mac)?.kind === "clash" &&
        conflictsFor("calendar.today", "E", mac),
    ).not.toEqual(expect.objectContaining({ owners: ["email.archive"] }));
    // A fixed command's key is refused, never replaced.
    expect(conflictsFor("calendar.today", "Enter", mac)?.kind).toBe("reserved");
    expect(conflictsFor("tasks.search", "Mod+[", mac)).toEqual({
      kind: "fixed",
      owner: "task-page.close",
      reason: "⌘[ runs “Close the task” in Tasks, which can't change.",
    });
  });

  it("a key the command already has is no conflict", () => {
    expect(conflictsFor("palette", "Mod+K", mac)).toBeNull();
  });
});

describe("keys a text field needs", () => {
  it("a command that works while you type can't take one; its own key stays allowed", () => {
    for (const key of [
      "Q",
      "Shift+Q",
      "Alt+Q",
      "Backspace",
      "Mod+V",
      "Mod+Z",
      "Mod+Shift+Z",
    ] as const)
      expect(conflictsFor("palette", key, mac)?.kind).toBe("reserved");
    expect(conflictsFor("palette", "Q", mac)).toEqual({
      kind: "reserved",
      reason: "Q is for typing, and “Command palette” also works in text fields.",
    });
    // ⌘J is free; Chat's ⌥↑ is its own default, so recording it again is no refusal.
    expect(conflictsFor("palette", "Mod+J", mac)).toBeNull();
    expect(conflictsFor("chat.prev", "Alt+ArrowUp", mac)).toBeNull();
    // A command that never runs in a field may take a letter.
    expect(conflictsFor("help", "Shift+Q", mac)).toBeNull();
  });

  it("a clash names how many others Replace takes the key from", () => {
    const clash = conflictsFor("help", "/", mac);
    expect(clash?.kind).toBe("clash");
    if (clash?.kind !== "clash") return;
    expect(clash.owners.length).toBeGreaterThan(1);
    expect(clash.reason).toContain(` and ${clash.owners.length - 1} more.`);
  });
});

describe("reservedKeys", () => {
  it("holds only keys no movable command has by default", () => {
    for (const platform of ["mac", "other"] as const) {
      const reserved = reservedKeys(platform);
      for (const c of COMMANDS.filter((x) => x.rebindable)) {
        for (const r of reserved) {
          const held = commandKeys(c.id, base).some((k) => k === r.key);
          expect(held ? `${c.id} holds reserved ${r.key}` : "").toBe("");
        }
      }
    }
  });

  it("lists the Mac's menu keys only on a Mac", () => {
    expect(reservedKeys("mac").map((r) => r.key)).toContain("Mod+H");
    expect(reservedKeys("other").map((r) => r.key)).not.toContain("Mod+H");
    expect(reservedKeys("mac").find((r) => r.key === "Mod+Q")?.reason).toBe("⌘Q quits Moduo.");
  });
});

// MV4-12b (specs/mail-v4.md §14, AC63): keyboard presets. No preset binds one key to two
// actions in a scope, starts a key on a chord's first step or hides a wider scope's key;
// a preset moves keys in Mail and in other modules (Tasks), a mounted page rebinds when it
// loads, and Moduo is the registry as written.
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import { applyKeyPreset, setKeyMap } from "./preset";
import {
  KEY_PRESETS,
  keyPresetId,
  keyPresetName,
  presetDef,
  presetMap,
  presetRegistry,
} from "./presets";
import {
  findChordPrefixClashes,
  findDuplicateBindings,
  findUndeclaredShadows,
  type HotkeyId,
  HOTKEYS,
} from "./registry";
import { HotkeyScope } from "./scope";
import { type AppHotkeyHandlers, isMacPlatform, useAppHotkeys } from "./use-app-hotkeys";

afterEach(() => {
  act(() => setKeyMap(null));
  cleanup();
});

function Bind({ handlers }: { handlers: AppHotkeyHandlers }) {
  useAppHotkeys(handlers);
  return null;
}

function press(init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    document.body.dispatchEvent(event);
  });
  return event;
}

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

describe("every preset (no collisions)", () => {
  for (const { id, name } of KEY_PRESETS) {
    it(`${name}: no key bound twice in a scope, on a Mac or on Windows`, () => {
      expect(findDuplicateBindings(presetRegistry(id))).toEqual([]);
    });
    it(`${name}: no key on a chord's first step, and no undeclared shadow`, () => {
      expect(findChordPrefixClashes(presetRegistry(id))).toEqual([]);
      expect(findUndeclaredShadows(presetRegistry(id))).toEqual([]);
    });
    it(`${name}: moves only bindings the registry has`, () => {
      for (const moved of Object.keys(presetMap(id) ?? {})) expect(HOTKEYS).toHaveProperty(moved);
    });
  }

  it("Moduo is the registry as written, and an unknown preset reads as Moduo", () => {
    expect(presetMap("moduo")).toBeNull();
    expect(presetMap("toString")).toBeNull();
    expect(keyPresetId("vim")).toBe("moduo");
    expect(keyPresetName("spark")).toBe("Spark");
    for (const id of Object.keys(HOTKEYS) as HotkeyId[])
      expect(presetDef(id, "moduo")).toBe(HOTKEYS[id]);
  });

  it("names the four presets as Settings draws them", () => {
    expect(KEY_PRESETS.map((p) => p.name)).toEqual([
      "Moduo",
      "Superhuman / Gmail",
      "Spark",
      "Apple Mail",
    ]);
  });
});

describe("a preset switches keys (AC63)", () => {
  it("in Mail: Superhuman's h snoozes and s pins, once its keys load", async () => {
    const snooze = rs.fn();
    const pin = rs.fn();
    render(
      <HotkeyScope scope="email">
        <Bind handlers={{ "email.snooze": snooze, "email.pin": pin }} />
      </HotkeyScope>,
    );
    press({ key: "h", code: "KeyH" });
    expect(snooze).toHaveBeenCalledTimes(1);
    // Moduo's s is nobody's (Snooze moved to h, Chat call 27).
    expect(press({ key: "s", code: "KeyS" }).defaultPrevented).toBe(false);
    applyKeyPreset("superhuman");
    await flush();
    press({ key: "h", code: "KeyH" });
    expect(snooze).toHaveBeenCalledTimes(2);
    press({ key: "s", code: "KeyS" });
    expect(pin).toHaveBeenCalledTimes(1);
    expect(snooze).toHaveBeenCalledTimes(2);
    // Back to Moduo: h still snoozes, and s pins no more.
    act(() => applyKeyPreset("moduo"));
    press({ key: "h", code: "KeyH" });
    expect(snooze).toHaveBeenCalledTimes(3);
    expect(press({ key: "s", code: "KeyS" }).defaultPrevented).toBe(false);
    expect(pin).toHaveBeenCalledTimes(1);
  });

  it("in Tasks: Spark's ⌘F searches the tasks, and / no longer does", async () => {
    const search = rs.fn();
    render(
      <HotkeyScope scope="tasks">
        <Bind handlers={{ "tasks.search": search }} />
      </HotkeyScope>,
    );
    applyKeyPreset("spark");
    await flush();
    press({ key: "/", code: "Slash" });
    expect(search).not.toHaveBeenCalled();
    press({ key: "f", code: "KeyF", ...(isMacPlatform() ? { metaKey: true } : { ctrlKey: true }) });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("a slower load of an earlier choice never wins over the latest one", async () => {
    const reply = rs.fn();
    render(
      <HotkeyScope scope="email">
        <Bind handlers={{ "email.reply": reply }} />
      </HotkeyScope>,
    );
    applyKeyPreset("apple");
    act(() => applyKeyPreset("moduo"));
    await flush();
    press({ key: "r", code: "KeyR" });
    expect(reply).toHaveBeenCalledTimes(1);
  });
});

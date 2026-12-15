// SN-2 (AC38, AC39, Assumptions 2–4): the keys that work now are the table's defaults, then
// the preset's, then the person's own; a "Go to" key follows the module order.

import { afterEach, describe, expect, it } from "@rstest/core";

import { liveDef } from "../hotkeys/live-def";
import { presetMap } from "../hotkeys/presets";
import {
  findChordPrefixClashes,
  findDuplicateBindings,
  type HotkeyDef,
  HOTKEYS,
  keysFor,
} from "../hotkeys/registry";
import { sanitizeKeymap } from "./bindings";
import {
  activeKeyMapFor,
  changedCount,
  commandKeys,
  type KeymapLayers,
  resetBinding,
  setBinding,
  TABLE_MODULES,
} from "./effective";
import {
  activeKeyMap,
  applyKeyPreset,
  resetKeymapForTest,
  setBindings,
  setKeymapModules,
  setPresetLayer,
} from "./layers";
import { goToKeys } from "./table";

/** The registry as `useAppHotkeys` binds it under these layers. */
function liveRegistry(l: KeymapLayers): Record<string, HotkeyDef> {
  const map = activeKeyMapFor(l) ?? {};
  return Object.fromEntries(
    Object.entries(HOTKEYS).map(([id, def]) => [id, { ...def, keys: map[id] ?? def.keys }]),
  );
}

const layers = (over: Partial<KeymapLayers> = {}): KeymapLayers => ({
  preset: null,
  bindings: {},
  modules: null,
  ...over,
});

afterEach(() => resetKeymapForTest());

describe("effectiveKeymap", () => {
  it("defaults, then preset, then yours", () => {
    const spark = presetMap("spark");
    // The table's default.
    expect(commandKeys("tasks.search", layers())).toEqual(["/"]);
    // The preset moves it.
    expect(commandKeys("tasks.search", layers({ preset: spark }))).toEqual(["Mod+F"]);
    // The person's own key beats the preset's.
    const mine = layers({ preset: spark, bindings: { "tasks.search": ["Mod+Shift+F"] } });
    expect(commandKeys("tasks.search", mine)).toEqual(["Mod+Shift+F"]);
    // Untouched commands follow the layers below: Spark's reply, the table's palette.
    expect(commandKeys("email.reply", mine)).toEqual(["Shift+R"]);
    expect(commandKeys("palette", mine)).toEqual(["Mod+K"]);
    // An unbound command has no key.
    expect(commandKeys("help", layers({ bindings: { help: [] } }))).toEqual([]);
    // A fixed command never takes a person's key.
    expect(commandKeys("settings", layers({ bindings: { settings: ["Mod+J"] } }))).toEqual([
      "Mod+,",
    ]);
    expect(changedCount({ settings: ["Mod+J"], help: [], "go.tasks": ["Mod+T"] })).toBe(2);
  });

  it("yours takes the key when a preset switched on later wants it", () => {
    // The person put Search tasks on ⌘G; Spark then moves Tasks' search to ⌘F, fine. But
    // if they had taken ⌘F for Filter, Spark's ⌘F search loses it: one key, one command.
    const l = layers({ preset: presetMap("spark"), bindings: { "tasks.filter": ["Mod+F"] } });
    expect(commandKeys("tasks.filter", l)).toEqual(["Mod+F"]);
    expect(commandKeys("tasks.search", l)).toEqual([]);
    expect(findDuplicateBindings(liveRegistry(l))).toEqual([]);
  });

  it("drops a chord whose first key the person took in the same scope", () => {
    // Email's g chords (g i, g s, …) start with G; the person's G for Archive takes it.
    const l = layers({ bindings: { "email.archive": ["G"] } });
    const chords = ["email.go-inbox", "email.go-sent"] as const;
    for (const id of chords) expect(commandKeys(id, l).some((k) => Array.isArray(k))).toBe(false);
    expect(findChordPrefixClashes(liveRegistry(l))).toEqual([]);
  });

  it("a key equal to the base drops the change; Reset and Reset all keep unknown ids", () => {
    const base = layers();
    expect(setBinding({}, "palette", ["Mod+K"], base)).toEqual({});
    const mine = setBinding({ "future.command": ["Mod+Y"] }, "palette", ["Mod+J"], base);
    expect(mine).toEqual({ "future.command": ["Mod+Y"], palette: ["Mod+J"] });
    expect(resetBinding(mine, "palette")).toEqual({ "future.command": ["Mod+Y"] });
    expect(resetBinding({ ...mine, help: [] }, "all")).toEqual({ "future.command": ["Mod+Y"] });
  });

  it("the stored keymap is cleaned entry by entry and keeps ids it doesn't know", () => {
    expect(
      sanitizeKeymap({
        version: 1,
        bindings: {
          palette: ["Mod+J"],
          "go.tasks": [],
          broken: [42],
          chord: [["G", "X"]],
          "from.a.newer.app": ["Mod+Y"],
        },
      }),
    ).toEqual({
      version: 1,
      bindings: {
        palette: ["Mod+J"],
        "go.tasks": [],
        chord: [["G", "X"]],
        "from.a.newer.app": ["Mod+Y"],
      },
    });
    expect(sanitizeKeymap("nonsense")).toEqual({ version: 1, bindings: {} });
    // A newer format this build can't read leaves the keys alone; so does a prototype key.
    expect(sanitizeKeymap({ version: 2, bindings: { palette: ["Mod+J"] } }).bindings).toEqual({});
    const proto = sanitizeKeymap(JSON.parse('{"version":1,"bindings":{"__proto__":["Q"]}}'));
    expect(Object.getPrototypeOf(proto.bindings)).toBe(Object.prototype);
  });
});

describe("Go to keys", () => {
  it("positional module keys follow the modules you may use, and your own Go to key", () => {
    // Someone without Calendar: Email is the 4th module, so ⌘4.
    const noCalendar = ["home", "notes", "tasks", "email", "contacts", "chat"];
    expect(commandKeys("go.email", layers({ modules: noCalendar }))).toEqual(["Mod+4"]);
    expect(commandKeys("go.calendar", layers({ modules: noCalendar }))).toEqual([]);
    // Before the top bar says, the table's order.
    expect(commandKeys("go.calendar", layers())).toEqual(["Mod+4"]);
    expect(TABLE_MODULES).toEqual([
      "home",
      "notes",
      "tasks",
      "calendar",
      "email",
      "contacts",
      "chat",
    ]);
    // A hidden tab keeps its place: the list the keymap gets includes it (ModuleTabs'
    // permitted items, hidden ones too), so nothing renumbers.
    expect(goToKeys(TABLE_MODULES, { bindings: {} }).get("go.chat")).toBe("Mod+7");

    // Rebinding Go to Tasks to ⌘T: the bar's key and the ⌘3 slot both follow.
    const mine = layers({ modules: TABLE_MODULES, bindings: { "go.tasks": ["Mod+T"] } });
    expect(goToKeys(TABLE_MODULES, { bindings: mine.bindings }).get("go.tasks")).toBe("Mod+T");
    const map = activeKeyMapFor(mine) ?? {};
    expect(map["module-3"]).toEqual(["Mod+T"]);
    // The others keep their numbers; ⌘3 is free.
    expect(map["module-4"]).toBeUndefined();
    expect(goToKeys(TABLE_MODULES, { bindings: mine.bindings }).get("go.calendar")).toBe("Mod+4");
  });

  it("positional module keys follow the module order and survive hiding", () => {
    // Someone who moved Chat second and hid Email (AC41, AC2): ⌘2 is Chat, and hidden
    // Email keeps ⌘6, its place in their order.
    const reordered = ["home", "chat", "notes", "tasks", "calendar", "email", "contacts"];
    expect(commandKeys("go.chat", layers({ modules: reordered }))).toEqual(["Mod+2"]);
    expect(commandKeys("go.notes", layers({ modules: reordered }))).toEqual(["Mod+3"]);
    expect(commandKeys("go.email", layers({ modules: reordered }))).toEqual(["Mod+6"]);
    expect(goToKeys(reordered, { bindings: {} }).get("go.contacts")).toBe("Mod+7");
    // The chrome's slot 2 opens the second module in the list (now Chat) and keeps ⌘2;
    // with Chat rebound to ⌘J, slot 2 takes ⌘J and ⌘2 is free.
    expect((activeKeyMapFor(layers({ modules: reordered })) ?? {})["module-2"]).toBeUndefined();
    const chatMine = layers({ modules: reordered, bindings: { "go.chat": ["Mod+J"] } });
    expect((activeKeyMapFor(chatMine) ?? {})["module-2"]).toEqual(["Mod+J"]);
    expect((activeKeyMapFor(chatMine) ?? {})["module-3"]).toBeUndefined();
  });

  it("a module whose number a person's key took shows no number in the sheet or the bar", () => {
    // Command palette took ⌘3 (Replace), then Tasks was reset: ⌘3 opens the palette.
    const bindings = { palette: ["Mod+3"] } as const;
    const layers = { preset: null, bindings, modules: TABLE_MODULES };
    expect(commandKeys("go.tasks", layers)).toEqual([]);
    expect(goToKeys(TABLE_MODULES, { bindings }).has("go.tasks")).toBe(false);
    expect(goToKeys(TABLE_MODULES, { bindings }).get("go.calendar")).toBe("Mod+4");
  });

  it("the slots follow the module list the top bar hands over", () => {
    setBindings({ "go.email": ["Mod+E"] });
    // No module list yet: slots keep their numbers.
    expect(activeKeyMap()?.["module-5"]).toBeUndefined();
    setKeymapModules(["home", "notes", "tasks", "email", "contacts", "chat"]);
    // Email is 4th for this person: slot 4 takes ⌘E, and slot 7 (nothing) has no key.
    expect(activeKeyMap()?.["module-4"]).toEqual(["Mod+E"]);
    expect(activeKeyMap()?.["module-7"]).toEqual([]);
    expect(keysFor(liveDef("module-4"), true)).toEqual(["Mod+E"]);
    expect(keysFor(liveDef("module-3"), true)).toEqual(["Mod+3"]);
  });

  it("a person's key reaches the bindings `useAppHotkeys` reads, before and after a preset", async () => {
    setBindings({ "tasks.search": ["Mod+Shift+F"] });
    expect(keysFor(liveDef("tasks.search"), true)).toEqual(["Mod+Shift+F"]);
    applyKeyPreset("spark");
    await new Promise((r) => setTimeout(r, 0));
    await import("../hotkeys/presets");
    await new Promise((r) => setTimeout(r, 0));
    expect(keysFor(liveDef("tasks.search"), true)).toEqual(["Mod+Shift+F"]);
    expect(keysFor(liveDef("email.reply"), true)).toEqual(["Shift+R"]);
    setPresetLayer(null);
    expect(keysFor(liveDef("email.reply"), true)).toEqual(["R"]);
  });
});

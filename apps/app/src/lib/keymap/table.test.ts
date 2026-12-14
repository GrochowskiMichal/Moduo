// SN-1 (specs/search-and-new.md, AC37): the one key table holds every key the app binds,
// with no duplicate ids and no key a keyboard can't press, and the registry's three checks
// (duplicates, undeclared shadows, chord prefixes) pass on it for a Mac and for Windows.
import { describe, expect, it } from "@rstest/core";

import {
  findChordPrefixClashes,
  findDuplicateBindings,
  findUndeclaredShadows,
  HOTKEYS,
  type HotkeyScope,
  SCOPE_PARENT,
} from "../hotkeys/registry";
import table from "./commands.json";
import { COMMANDS, goToKeys, isPositionalKey, type KeySpec, POSITIONAL_COMMANDS } from "./table";

const MODIFIERS = new Set(["Mod", "Control", "Alt", "Shift", "Meta"]);
const NAMED = new Set([
  "Escape",
  "Enter",
  "Space",
  "Tab",
  "Backspace",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
]);

/** Why a keystroke string can't be pressed, or null. "Mod++" is ⌘ and the + key. */
function keystrokeProblem(stroke: unknown): string | null {
  if (typeof stroke !== "string" || stroke === "") return "not a string";
  const plusKey = stroke.endsWith("++") || stroke === "+";
  const parts = (plusKey ? stroke.slice(0, -1) : stroke).split("+");
  const key = plusKey ? "+" : parts.pop();
  if (plusKey) parts.pop();
  if (!key) return "no key";
  if (MODIFIERS.has(key)) return "only modifiers";
  if (key.length !== 1 && !NAMED.has(key)) return `unknown key ${key}`;
  if (key.length === 1 && /[a-z]/.test(key)) return `lower-case ${key}`;
  for (const m of parts) if (!MODIFIERS.has(m)) return `unknown modifier ${m}`;
  if (new Set(parts).size !== parts.length) return "a modifier twice";
  return null;
}

function keyProblem(key: KeySpec): string | null {
  if (typeof key === "string") return keystrokeProblem(key);
  if (Array.isArray(key)) {
    if (key.length !== 2) return "a chord has two steps";
    return keystrokeProblem(key[0]) ?? keystrokeProblem(key[1]);
  }
  if (isPositionalKey(key))
    return key.positional.includes("{n}")
      ? keystrokeProblem(key.positional.replace("{n}", "1"))
      : "positional without {n}";
  if ("key" in key && (key.only === "mac" || key.only === "other"))
    return keystrokeProblem(key.key);
  return "unreadable key";
}

/** Settings' headings (the spec's SN-1 design): General, Search and New, Go to, the modules. */
const HEADINGS: readonly string[] = [
  "General",
  "Search and New",
  "Go to",
  "Home",
  "Notes",
  "Tasks",
  "Calendar",
  "Email",
  "Contacts",
  "Chat",
];

describe("the key table", () => {
  it("every command id is unique and every key parses", () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect((table as { version: number }).version).toBe(1);

    const scopes = new Set<HotkeyScope>([
      "global",
      ...(Object.keys(SCOPE_PARENT) as HotkeyScope[]),
    ]);
    const problems: string[] = [];
    for (const c of COMMANDS) {
      if (!c.label.trim()) problems.push(`${c.id} has no label`);
      // Pinned here, not read from the generated list (that one comes from this table).
      if (!HEADINGS.includes(c.group)) problems.push(`${c.id} has group ${c.group}`);
      if (!scopes.has(c.scope)) problems.push(`${c.id} has scope ${c.scope}`);
      if (typeof c.rebindable !== "boolean") problems.push(`${c.id} has no rebindable`);
      if (c.defaultKeys.length === 0) problems.push(`${c.id} has no key`);
      for (const k of [...c.defaultKeys, ...(c.web ?? [])]) {
        const why = keyProblem(k);
        if (why) problems.push(`${c.id}: ${JSON.stringify(k)} ${why}`);
      }
    }
    expect(problems).toEqual([]);
    // The checker itself catches what it should.
    expect(keyProblem("Mod+k" as KeySpec)).toBe("lower-case k");
    expect(keyProblem("Ctrl+K" as KeySpec)).toBe("unknown modifier Ctrl");
    expect(keyProblem(["G"] as unknown as KeySpec)).toBe("a chord has two steps");
    expect(keyProblem({ positional: "Mod+1" })).toBe("positional without {n}");
    expect(keyProblem("Mod++")).toBeNull();
  });

  it("registry checks run over the table", () => {
    // HOTKEYS is the table's view: one binding per command, "Go to" as module slots.
    const bound = COMMANDS.length - POSITIONAL_COMMANDS.length;
    expect(Object.keys(HOTKEYS)).toHaveLength(bound + POSITIONAL_COMMANDS.length);
    for (const c of COMMANDS) {
      if (POSITIONAL_COMMANDS.includes(c)) continue;
      expect(HOTKEYS[c.id as keyof typeof HOTKEYS]?.keys).toEqual(c.defaultKeys);
    }
    expect(findDuplicateBindings(HOTKEYS)).toEqual([]);
    expect(findUndeclaredShadows(HOTKEYS)).toEqual([]);
    expect(findChordPrefixClashes(HOTKEYS)).toEqual([]);
  });

  it("gives each module you may use its place's key", () => {
    expect(POSITIONAL_COMMANDS.map((c) => c.params?.module)).toEqual([
      "home",
      "notes",
      "tasks",
      "calendar",
      "email",
      "contacts",
      "chat",
    ]);
    // Calendar hidden by permissions: Email moves up to ⌘4, as the tabs do.
    const keys = goToKeys(["home", "notes", "tasks", "email", "contacts", "chat"]);
    expect(keys.get("go.email")).toBe("Mod+4");
    expect(keys.get("go.chat")).toBe("Mod+6");
    expect(keys.has("go.calendar")).toBe(false);
    expect(HOTKEYS["module-7"].keys).toEqual(["Mod+7"]);
  });

  it("keeps the fixed keys unmovable", () => {
    const fixed = COMMANDS.filter((c) => !c.rebindable).map((c) => c.id);
    for (const id of ["settings", "zoom-in", "zoom-out", "zoom-reset", "panel.back", "email.open"])
      expect(fixed).toContain(id);
    expect(fixed).not.toContain("palette");
  });
});

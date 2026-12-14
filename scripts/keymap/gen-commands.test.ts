// The key table's generated types are in step with the table (SN-1): editing
// commands.json without `bun run gen:keymap` fails `bun run verify` here.
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { expected, GEN_PATH, generate } from "./gen-commands";

describe("gen-commands", () => {
  it("commands.gen.ts matches commands.json", () => {
    expect(readFileSync(GEN_PATH, "utf8")).toBe(expected());
  });

  it("expands positional commands into module slots", () => {
    const text = generate({
      commands: [
        { id: "a", group: "General", defaultKeys: ["Mod+K"] },
        { id: "go.x", group: "Go to", defaultKeys: [{ positional: "Mod+{n}" }] },
        { id: "go.y", group: "Go to", defaultKeys: [{ positional: "Mod+{n}" }] },
      ],
    });
    expect(text).toContain('| "module-1"\n  | "module-2";');
    expect(text).toContain('| "go.x"\n  | "go.y";');
  });
});

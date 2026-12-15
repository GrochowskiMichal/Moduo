// HW-4: `overrides` covers a command's own keys only. Home's ← takes ← from the
// page keys on purpose; moved onto ⌘K or E it would hide those without saying so.

import { describe, expect, it } from "@rstest/core";

import { conflictsFor } from "./conflicts";
import { type KeymapLayers, TABLE_MODULES } from "./effective";

const mac = {
  layers: { preset: null, bindings: {}, modules: TABLE_MODULES } satisfies KeymapLayers,
  isMac: true,
};

describe("conflictsFor with overrides", () => {
  it("lets a command keep the wider key it overrides on purpose", () => {
    expect(conflictsFor("home.tile-left", "ArrowLeft", mac)).toBeNull();
  });

  it("reports a wider command a moved key would hide", () => {
    const palette = conflictsFor("home.tile-left", "Mod+K", mac);
    expect(palette?.kind === "clash" && palette.owners).toContain("palette");
    const edit = conflictsFor("home.move-right", "E", mac);
    expect(edit?.kind === "clash" && edit.owners).toContain("home.toggle-edit");
  });
});

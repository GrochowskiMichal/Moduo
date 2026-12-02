// NV-20 contract tests (specs/native-visual-parity.md): a scene can hold mid-load, on both
// players, and a "loading" scene does.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { loadScenes, STEP_KINDS } from "./scenes";

const root = path.resolve(import.meta.dir, "../..");

describe("NV-20: the loading scene", () => {
  it("holds the load on both sides", () => {
    expect(STEP_KINDS).toContain("hold");
    const scene = loadScenes().scenes.find((s) => s.id === "loading");
    expect(scene).toBeDefined();
    expect(scene!.web.steps[0]).toEqual({ do: "hold" });
    expect(scene!.native.steps[0]).toEqual({ do: "hold" });
    expect(
      readFileSync(path.join(root, "e2e/parity/web.ts"), "utf8"),
    ).toContain('"hold"');
    expect(
      readFileSync(
        path.join(root, "apps/native/crates/app/src/parity.rs"),
        "utf8",
      ),
    ).toContain('"hold"');
  });
});

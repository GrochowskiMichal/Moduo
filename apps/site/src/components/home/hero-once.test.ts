// The home hero renders once: Scene.astro sets it in the scene's hero slot, where the interlock
// holds it while the mark grows over it. A second <Hero /> on the page stood a plain copy above
// the scene, and the scroll animation started from the one under it (prod, 2026-12-12).
import { readFileSync } from "node:fs";

import { describe, expect, it } from "@rstest/core";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("home page", () => {
  it("renders the hero only through the scene", () => {
    expect(read("./Scene.astro")).toContain("<Hero />");
    expect(read("../../pages/index.astro")).not.toMatch(/<Hero\b/);
  });
});

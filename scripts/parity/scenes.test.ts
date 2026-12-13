// NV-1 contract tests: the parity scene list (specs/native-visual-parity.md).
// One list, two players: every scene must be playable by the web capture
// (NV-2) and the native capture (NV-3), and must say which regions the diff
// (NV-4) judges. Pure: no stack, no browser.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { loadScenes, REGIONS, resolveWebPath, STEP_KINDS } from "./scenes";
import { PARITY_FIXTURE } from "./seed";

const file = loadScenes();
const handles = new Set(PARITY_FIXTURE.tasks.map((t) => t.handle));
const projects = new Set(PARITY_FIXTURE.projects.map((p) => p.name));
const views = new Set(PARITY_FIXTURE.views.map((v) => v.name));

/** The brief's first cut: each must be in the list. */
const FIRST_CUT = [
  "inbox-list",
  "project-list-grouped",
  "my-tasks-folded",
  "project-board",
  "project-timeline",
  "focus",
  "upcoming",
  "inbox-triage",
  "detail-rich",
  "rail",
  "row-menu",
  "filter-menu",
  "display-menu",
  "status-picker",
  "date-picker",
  "new-project",
  "template-dialog",
  "time-report",
  "full-page",
  "empty-project",
  "module-placeholder",
  "quick-add",
];

function refsOf(step: Record<string, unknown>): void {
  if (typeof step.task === "string") expect(handles).toContain(step.task);
  if (typeof step.project === "string") expect(projects).toContain(step.project);
  if (typeof step.view === "string") expect(views).toContain(step.view);
}

describe("parity scenes", () => {
  it("every scene has a web and a native recipe", () => {
    expect(file.scenes.length).toBeGreaterThanOrEqual(FIRST_CUT.length);
    const ids = file.scenes.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of FIRST_CUT) expect(ids).toContain(id);
    for (const scene of file.scenes) {
      expect(scene.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(Object.keys(file.looks)).toContain(scene.look);
      // Web: a deep link inside the app whose placeholders all resolve, then steps.
      expect(scene.web.path.startsWith("/")).toBe(true);
      const path = resolveWebPath(scene.web.path);
      expect(path).not.toMatch(/[{}]/);
      expect(Array.isArray(scene.web.steps)).toBe(true);
      // Native: the same steps vocabulary, starting from a fresh window, so never empty.
      expect(scene.native.steps.length).toBeGreaterThan(0);
      for (const step of [...scene.web.steps, ...scene.native.steps]) {
        expect(STEP_KINDS).toContain(step.do);
        refsOf(step as Record<string, unknown>);
      }
      if (scene.task) expect(handles).toContain(scene.task);
    }
  });

  it("every scene names its regions", () => {
    expect([...REGIONS]).toEqual(["topbar", "rail", "centre", "detail", "bottombar", "header"]);
    expect(file.regions).toEqual([...REGIONS]);
    for (const scene of file.scenes) {
      expect(scene.regions.length).toBeGreaterThan(0);
      expect(new Set(scene.regions).size).toBe(scene.regions.length);
      for (const region of scene.regions) expect(REGIONS).toContain(region);
    }
    // A scene with a task open shows the detail pane; one without, never judges it.
    for (const scene of file.scenes.filter((s) => s.detail)) {
      expect(scene.regions).toContain("detail");
    }
  });
});

describe("NV-17: dialogs and sheets", () => {
  it("an import scene opens Import tasks on both sides", () => {
    const scene = file.scenes.find((s) => s.surface === "import-tasks");
    expect(scene).toBeDefined();
    expect(scene!.web.steps).toContainEqual({
      do: "open",
      surface: "import-tasks",
    });
    expect(scene!.native.steps).toContainEqual({
      do: "open",
      surface: "import-tasks",
    });
    const root = path.resolve(import.meta.dir, "../..");
    expect(readFileSync(path.join(root, "e2e/parity/web.ts"), "utf8")).toContain('"import-tasks"');
    // On Rune the scene player that opens a surface is parity/run.rs, beside parity/mod.rs.
    const native = ["parity/mod.rs", "parity/run.rs"]
      .map((f) => readFileSync(path.join(root, "apps/native/crates/app/src", f), "utf8"))
      .join("\n");
    expect(native).toContain('"import-tasks"');
  });

  it("the templates scene shows the Templates page on both sides, no dialog over it", () => {
    const scene = file.scenes.find((s) => s.id === "template-dialog")!;
    const rs = readFileSync(
      path.resolve(import.meta.dir, "../../apps/native/crates/app/src/parity/mod.rs"),
      "utf8",
    );
    expect(scene.surface).toBe("templates");
    expect(rs).not.toContain('"templates-new-project"');
  });
});

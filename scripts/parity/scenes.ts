// The parity scene list (specs/native-visual-parity.md, NV-1): e2e/parity/scenes.json
// typed, plus what both players need to read it. One list, two players: the
// web capture (NV-2) opens `web.path` signed in as the parity person and plays
// `web.steps`; the native capture (NV-3, MODUO_SCENE=<id>) starts a fresh
// window and plays `native.steps` through the app's own actions.
//
// Steps share one vocabulary (STEP_KINDS):
//   place   open a place: { place: "inbox" | "today" | "upcoming" | "mine" | "all" | "templates" | … }
//           or { project: <name> } or { view: <name> }
//   layout  { layout: "list" | "board" | "timeline" }
//   select  { task: <handle> }: the task open in the detail pane
//   fold    { group: <label> }: fold a list group
//   open    { surface, task? }: a menu, picker, dialog or page (row-menu, filter-menu,
//           display-menu, status-picker, date-picker, new-project, templates,
//           time-report, import-tasks, full-page, quick-add)
//   hover   { target }: the pointer over one element (otherwise none is)
//   module  { module }: a top-bar module tab
//   scroll  { region, to }: scroll a region to a named part
//   hold    {} first: the scene stays mid-load (web: the Tasks reads never answer; native:
//           the Tasks frame never takes the store's data), so the picture is the loading state
// Names (projects, views, handles) are the seed's (scripts/parity/seed.ts); a
// web path names them as {project:<name>}, {view:<name>} and {task:<handle>}.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ./fixture, not ./seed: Playwright (NV-2) loads this under Node, and seed.ts is Bun-only.
import { LEGACY_SHADE_TINT, type LegacyShade } from "../../apps/app/src/lib/theme-model";
import { PARITY_FIXTURE, parityId } from "./fixture";

export const REGIONS = ["topbar", "rail", "centre", "detail", "bottombar", "header"] as const;
export type Region = (typeof REGIONS)[number];

export const STEP_KINDS = [
  "place",
  "layout",
  "select",
  "fold",
  "open",
  "hover",
  "module",
  "scroll",
  "hold",
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export type Step = {
  do: StepKind;
  place?: string;
  project?: string;
  view?: string;
  layout?: "list" | "board" | "timeline";
  task?: string;
  group?: string;
  surface?: string;
  target?: string;
  module?: string;
  region?: Region;
  to?: string;
};

export type Scene = {
  id: string;
  title: string;
  /** The place open in the centre: a scope, "project:<name>" or "view:<name>". */
  place: string;
  layout: "list" | "board" | "timeline";
  /** The task the scene is about (by handle), if any. */
  task: string | null;
  /** Whether the task is open in the detail pane. */
  detail: boolean;
  surface: string | null;
  hover: string | null;
  look: string;
  /** The regions the diff judges (NV-4). */
  regions: Region[];
  /** A window of its own (logical px) instead of the file's, e.g. a narrow centre (NV-9). */
  window?: { width: number; height: number };
  web: { path: string; steps: Step[] };
  native: { steps: Step[] };
};

export type ScenesFile = {
  version: number;
  window: { width: number; height: number; scale: number };
  now: string;
  timezone: string;
  regions: Region[];
  looks: Record<string, Look>;
  scenes: Scene[];
};

/** One look of the sweep (NV-19): shade and accent default to the app's (black, mono). */
export type Look = {
  theme: string;
  density: string;
  radius: string;
  shade?: string;
  accent?: string;
};

/** A look as the app's own appearance keys (lib/appearance.ts): "default" radius is "soft". */
/**
 * The stored appearance for a look, in the TH-4 shape (apps/app/src/lib/appearance-state.ts).
 * The native app still renders the legacy look (theme + shade "black" = Black), so a dark look
 * pins the Black surface rather than the web's Dark default.
 */
export function appearanceOf(look: Look) {
  return {
    surface: look.theme === "light" ? "light" : "black",
    matchSystem: false,
    tint: LEGACY_SHADE_TINT[(look.shade ?? "black") as LegacyShade] ?? "neutral",
    accent: look.accent ?? "mono",
    density: look.density,
    radius: look.radius === "default" ? "soft" : look.radius,
  };
}

export const SCENES_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../e2e/parity/scenes.json",
);

export function loadScenes(): ScenesFile {
  return JSON.parse(readFileSync(SCENES_PATH, "utf8")) as ScenesFile;
}

export function sceneById(id: string): Scene {
  const scene = loadScenes().scenes.find((s) => s.id === id);
  if (!scene) throw new Error(`No parity scene "${id}" in e2e/parity/scenes.json.`);
  return scene;
}

const KNOWN = {
  project: new Set(PARITY_FIXTURE.projects.map((p) => p.name)),
  view: new Set(PARITY_FIXTURE.views.map((v) => v.name)),
  task: new Set(PARITY_FIXTURE.tasks.map((t) => t.handle)),
};

/** A web path with its {project:…}, {view:…} and {task:…} names turned into the seed's ids. */
export function resolveWebPath(webPath: string): string {
  return webPath.replace(
    /\{(project|view|task):([^}]+)\}/g,
    (whole, kind: keyof typeof KNOWN, name: string) => {
      if (!KNOWN[kind].has(name))
        throw new Error(`The parity seed has no ${kind} "${name}" (${whole}).`);
      return encodeURIComponent(parityId(kind, name));
    },
  );
}

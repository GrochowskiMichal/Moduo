// HW-48 — a Project progress tile's config (light: the catalog reads it at
// first load for the title's link). `projectId` is the tile's own pick; with
// none, the tile follows its page's project (HW-6). `face` is "timedone" for
// the time-against-done face; anything else is the default, open against done.

import type { WidgetLink } from "./registry/types";

export type ProgressFace = "open" | "timedone";

export interface ProgressConfig {
  projectId: string | null;
  face: ProgressFace;
}

export function readProgressConfig(config: Record<string, unknown>): ProgressConfig {
  const id = config.projectId;
  return {
    projectId: typeof id === "string" && id ? id : null,
    face: config.face === "timedone" ? "timedone" : "open",
  };
}

/** A project in Tasks: the place is its id. */
export function projectLink(projectId: string): WidgetLink {
  return { route: "/tasks", search: { place: projectId }, module: "Tasks" };
}

/** The title's and ⌘-click's place: the picked project; null follows the catalog's route. */
export function progressLink(config: Record<string, unknown>): WidgetLink | null {
  const { projectId } = readProgressConfig(config);
  return projectId ? projectLink(projectId) : null;
}

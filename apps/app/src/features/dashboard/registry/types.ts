// DB-5 — widget registry types. The registry is split into two halves:
//   • catalog.ts — pure metadata + predicates (sizes, default config, permission
//     lane, platform gate). No React, so it's unit-testable without pulling the
//     component graph into vitest (dodges the `@/lib` value-import trap).
//   • widget-registry.tsx — the type → component map (app-only).
// This file holds the shared types both halves + the widget bodies consume.

import type { ComponentType } from "react";

import type { RuntimeCapabilities } from "@/lib/runtime.types";

import type { WidgetInstance, WidgetSize, WidgetType } from "../engine/types";

/**
 * The client-visible permission lanes the workspace context exposes
 * (`modulePermissions`). Contacts, Calendar and the spine all ride the Tasks
 * lane at alpha; Notes has its own. Email/Time-tracking are capability-gated,
 * not permission-gated, so they omit this.
 */
/** What gates a widget: the runtime, plus whether ANW is on for the workspace (ANW-12). */
export type WidgetCaps = RuntimeCapabilities & { anw?: boolean };

export type WidgetPermissionModule = "tasks" | "notes";

/** Pure catalog entry for one widget type — no component, safe to unit-test. */
export interface WidgetMeta {
  type: WidgetType;
  /** Frame-header label (sentence case, R8). */
  label: string;
  /** User-facing module name for the "no access" placeholder ("Contacts", "Tasks"…). */
  moduleLabel?: string;
  /** Supported sizes; `defaultSize` must be one of these. */
  sizes: readonly WidgetSize[];
  defaultSize: WidgetSize;
  /** Seed config for a freshly-added instance (opaque to the engine). */
  defaultConfig: Record<string, unknown>;
  /** Write-permission lane; "view" → read-only, "none" → placeholder + hidden from gallery. */
  permissionModule?: WidgetPermissionModule;
  /** Platform gate (email/time-tracking on desktop). Omitted = always available. */
  isAvailable?: (caps: WidgetCaps) => boolean;
  /** Route the header "open" affordance deep-links to (e.g. "/tasks"). Omit = no header link. */
  openRoute?: string;
  /** The place in that route (`{ place: "today" }` is Tasks' Focus, HW-11). */
  openSearch?: Readonly<Record<string, string>>;
  /**
   * Where this tile's title and ⌘-click go when it depends on the tile's own
   * config (HW-15 View: the source's module). Null falls back to `openRoute`.
   */
  linkFor?: (config: Record<string, unknown>) => WidgetLink | null;
  /**
   * The body draws its own title row through the kit's `<Tile>` (HW-3). Set
   * it when a widget block moves its body to the kit; until then the frame
   * draws the old header above the body.
   */
  drawsOwnTitle?: boolean;
  /**
   * A face (HW-40, features/dashboard/faces): the face is the widget, so it
   * has no title row (H75 a) and settings offer no Title row switch.
   */
  face?: boolean;
  /**
   * The body never draws a title row (HW-45 Quick capture, the studio's
   * `noTitle`), so settings offer no Title row switch.
   */
  titleless?: true;
  /**
   * The kind that replaces this one (specs/home-widgets.md assumption 12):
   * every saved tile of this kind opens as it, at the nearest size it offers
   * that fits in place (`retireReplacedKinds`), and this kind leaves the
   * gallery. Set by the widget block that builds the successor.
   */
  replacedBy?: WidgetType;
  /**
   * Shown only while agents are on for the workspace (AC12, HW-5): in the
   * gallery and on Home. A placed tile stays in the layout, its cells kept,
   * and comes back when agents are on again (`shownOnHome`).
   */
  needsAgents?: true;
}

/** A tile's link into its module: the route, its place, and the module's name. */
export interface WidgetLink {
  route: string;
  search?: Readonly<Record<string, string>>;
  /** "Open in <module>" in the expanded view. */
  module?: string;
}

/** Props every widget body receives. Data comes from the shared data context. */
export interface WidgetComponentProps {
  widget: WidgetInstance;
  size: WidgetSize;
  /** false when the module permission is only "view" — writes must be disabled. */
  canWrite: boolean;
  /** Merge a patch into this widget's persisted config (position-preserving, DB-6). */
  updateConfig: (patch: Record<string, unknown>) => void;
}

export type WidgetComponent = ComponentType<WidgetComponentProps>;

/** Full registry entry = catalog metadata + its rendered component. */
export interface WidgetDefinition extends WidgetMeta {
  Component: WidgetComponent;
}

export type { WidgetSize, WidgetType };

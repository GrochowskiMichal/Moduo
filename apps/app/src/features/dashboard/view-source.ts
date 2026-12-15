// HW-15 — W37 View (specs/home-widgets.md, studio-group1.js `viewW`): any saved
// list, drawn with its module's own row. The widget's source lives in its
// config as `source: { kind, … }`, one kind per module's list:
//
//   tasks-view     a saved Tasks view                 { viewId }
//   tasks-place    a Tasks place: mine, all, upcoming or a project id  { place }
//   chat-channel   a Chat channel                     { channelId }
//
// HW-15b adds `notes-folder` here: one entry in VIEW_SOURCE_KINDS, its reader in
// `readViewSource`, its link in `viewModuleLink`, and its group in the picker.
// A kind this client doesn't know (a newer client's) is kept in the config and
// drawn quietly; nothing here ever writes over it.
//
// Pure: no React, no IO. The data context imports it eagerly, so keep it small.

import { isKnownKind } from "./engine/grid-engine";
import type { DashboardLayout, WidgetSize } from "./engine/types";

export type ViewSource =
  | { kind: "tasks-view"; viewId: string }
  | { kind: "tasks-place"; place: string }
  | { kind: "chat-channel"; channelId: string };

export type ViewSourceKind = ViewSource["kind"];

/** The module each source kind belongs to (the picker's groups, "Open in …"). */
export const VIEW_SOURCE_KINDS: Readonly<Record<ViewSourceKind, { module: "Tasks" | "Chat" }>> = {
  "tasks-view": { module: "Tasks" },
  "tasks-place": { module: "Tasks" },
  "chat-channel": { module: "Chat" },
};

export type ViewSourceRead =
  | { state: "unset" }
  | { state: "known"; source: ViewSource }
  /** A source a newer client saved: kept, drawn as "Update Moduo". */
  | { state: "unknown" };

const id = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** The widget's source, read safely from its config. */
export function readViewSource(config: Record<string, unknown>): ViewSourceRead {
  const raw = config.source;
  if (!raw || typeof raw !== "object") return { state: "unset" };
  const s = raw as Record<string, unknown>;
  switch (s.kind) {
    case "tasks-view": {
      const viewId = id(s.viewId);
      return viewId ? { state: "known", source: { kind: "tasks-view", viewId } } : UNSET;
    }
    case "tasks-place": {
      const place = id(s.place);
      return place ? { state: "known", source: { kind: "tasks-place", place } } : UNSET;
    }
    case "chat-channel": {
      const channelId = id(s.channelId);
      return channelId ? { state: "known", source: { kind: "chat-channel", channelId } } : UNSET;
    }
    default:
      return typeof s.kind === "string" && s.kind !== "" ? { state: "unknown" } : UNSET;
  }
}

const UNSET: ViewSourceRead = { state: "unset" };

/** The config patch that picks a source (through `updateConfig`). */
export function viewSourcePatch(source: ViewSource): Record<string, unknown> {
  return { source: { ...source } };
}

/** The picker's value for a source: "tasks-view:<id>", "chat-channel:<id>". */
export function encodeViewSource(source: ViewSource): string {
  switch (source.kind) {
    case "tasks-view":
      return `tasks-view:${source.viewId}`;
    case "tasks-place":
      return `tasks-place:${source.place}`;
    case "chat-channel":
      return `chat-channel:${source.channelId}`;
  }
}

/** A picker value back as a source; null for anything else. */
export function decodeViewSource(value: string): ViewSource | null {
  const at = value.indexOf(":");
  if (at <= 0) return null;
  const read = readViewSource({
    source: (() => {
      const kind = value.slice(0, at);
      const rest = value.slice(at + 1);
      if (kind === "tasks-view") return { kind, viewId: rest };
      if (kind === "tasks-place") return { kind, place: rest };
      if (kind === "chat-channel") return { kind, channelId: rest };
      return null;
    })(),
  });
  return read.state === "known" ? read.source : null;
}

// ── the face ────────────────────────────────────────────────────────────────

export type ViewFace = "list" | "urgency";

/** The sizes "by urgency" is drawn at (group 4's `urgencyW`). */
export const URGENCY_SIZES: readonly WidgetSize[] = ["2x2", "4x2"];

/** Whether a source can be drawn by urgency: a Tasks list. */
export function offersUrgency(source: ViewSource | null): boolean {
  return source !== null && VIEW_SOURCE_KINDS[source.kind].module === "Tasks";
}

/** The face the tile draws: by urgency for a Tasks list at 2×2 and 4×2, else the list. */
export function viewFaceOf(
  config: Record<string, unknown>,
  source: ViewSource | null,
  size: WidgetSize,
): ViewFace {
  return config.face === "urgency" && offersUrgency(source) && URGENCY_SIZES.includes(size)
    ? "urgency"
    : "list";
}

// ── what the data context reads ─────────────────────────────────────────────

export type ViewNeeds = {
  /** A View is placed (its settings list the channels to pick from). */
  any: boolean;
  /** A View shows a Tasks list: the shared store, the saved views. */
  tasks: boolean;
  /** The channels Views show, sorted, each once. */
  chatChannelIds: string[];
};

/** What the placed View widgets' sources need, across every page. */
export function viewNeeds(layout: DashboardLayout): ViewNeeds {
  let any = false;
  let tasks = false;
  const channels = new Set<string>();
  for (const page of layout.pages) {
    for (const w of page.widgets) {
      if (!isKnownKind(w.type) || w.type !== "view") continue;
      any = true;
      const read = readViewSource(w.config);
      if (read.state !== "known") continue;
      if (read.source.kind === "chat-channel") channels.add(read.source.channelId);
      else tasks = true;
    }
  }
  return { any, tasks, chatChannelIds: [...channels].sort() };
}

// ── where the title and ⌘-click go ──────────────────────────────────────────

export type ViewModuleLink = {
  route: string;
  search?: Readonly<Record<string, string>>;
  /** "Open in <module>" in the expanded view. */
  module: string;
};

/** The source's own place in its module; null while unset (the catalog's default). */
export function viewModuleLink(config: Record<string, unknown>): ViewModuleLink | null {
  const read = readViewSource(config);
  if (read.state !== "known") return null;
  const s = read.source;
  switch (s.kind) {
    case "tasks-view":
      return { route: "/tasks", search: { place: `view:${s.viewId}` }, module: "Tasks" };
    case "tasks-place":
      return { route: "/tasks", search: { place: s.place }, module: "Tasks" };
    case "chat-channel":
      return { route: "/chat", search: { c: s.channelId }, module: "Chat" };
  }
}

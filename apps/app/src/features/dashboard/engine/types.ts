// The dashboard grid's data model — the single source of truth for the bounded
// 8×4 "Home" grid (spec: dashboard-rebuild.md, DB-1; layout v2: home-widgets.md, HW-1).
//
// This file is pure declaration: constants, the widget-type vocabulary, and the
// serialisable shapes that get stored in `dashboard_layouts.pages` (Supabase) and
// mirrored to the local cache. The geometry ALGORITHMS live in `grid-engine.ts`;
// keep this file free of logic so both the engine and the (later) React layer can
// import the model without pulling in anything else.

/** The grid is always this many columns/rows and never scrolls (AC1). */
export const GRID_COLS = 8;
export const GRID_ROWS = 4;

/**
 * The six widget footprints (HW-1, spec H1 c). No other spans exist. The id is
 * the span itself ("columns x rows") so a stored size can never be confused with
 * the v1 presets, whose letters meant other spans (v1 "S" was 2×2, today's Large).
 */
export const WIDGET_SIZES = ["1x1", "2x1", "2x2", "4x2", "4x4", "8x2"] as const;

/** A widget footprint, in ascending order (gallery / picker ordering). */
export type WidgetSize = (typeof WIDGET_SIZES)[number];

/** Cell span (columns × rows) for each size. */
export const SIZE_SPANS: Record<WidgetSize, { w: number; h: number }> = {
  "1x1": { w: 1, h: 1 },
  "2x1": { w: 2, h: 1 },
  "2x2": { w: 2, h: 2 },
  "4x2": { w: 4, h: 2 },
  "4x4": { w: 4, h: 4 },
  "8x2": { w: 8, h: 2 },
};

/** The name a person sees for each size (the spec's six names). */
export const SIZE_LABELS: Record<WidgetSize, string> = {
  "1x1": "Small",
  "2x1": "Medium",
  "2x2": "Large",
  "4x2": "Extra large",
  "4x4": "Big",
  "8x2": "Wide",
};

/** Layout v1's four presets and the v2 size each one opens as (same span, new name). */
export const V1_SIZE_MAP: Record<"S" | "M" | "L" | "XL", WidgetSize> = {
  S: "2x2",
  M: "4x2",
  L: "4x4",
  XL: "8x2",
};

/** The layout version this client writes. v1 converts on read; v2 is written on the first save. */
export const LAYOUT_VERSION = 2;

/**
 * The v1 widget catalogue (spec §Widget catalog). Declared as a runtime array so
 * `sanitize` has a Set of known types to validate persisted layouts against — a
 * bare TS union gives nothing at runtime. The union type is derived from it.
 *
 * These are the geometry engine's notion of "a known type". Which subset is
 * actually offered in the gallery (permission- / capability-gated) is a registry
 * concern layered on top in DB-5 — the engine only needs to know a type is real.
 */
export const WIDGET_TYPES = [
  // HW-10: W09 Focus, the queue's next tasks. It replaced "tasks" (a saved
  // Tasks tile opens as Focus: registry/successors.ts).
  "focus",
  "notes",
  "calendar",
  "timetracking",
  "email",
  "recently-linked",
  "activity",
  "needs-attention",
  "reconnect",
  "clock",
  "weather",
  "pomodoro",
  "countdown",
  "quick-capture",
  "habits",
  "pinned",
  "chat",
  // TV-H1: Tasks' Team (with Chat's "now" line, CH70) and Upcoming widgets.
  "team",
  "upcoming",
  // An ambient mix placed around your head, generated live (features/soundspace).
  "soundspace",
  // ANW-12: the D.I. Board, offered only in ANW workspaces.
  "board",
  // HW-12: Today (W01), the day line; replaces "calendar".
  "today",
  // HW-11: Focus timer (W10), the shared Focus run; replaces "pomodoro".
  "focus-timer",
  // HW-15: View (W37), any saved list drawn with its module's row.
  "view",
  // HW-14: Deadlines (W05), the next due dates as days left; new, replaces nothing.
  "deadlines",
  // HW-20: Waiting on (W14), where the ball is in someone else's court; new, replaces nothing.
  "waiting-on",
  // HW-18: Inbox (W49), Mail's own rows; replaces "email".
  "inbox",
  // HW-21: On my plate (W15), what waits on you; new, replaces nothing.
  "on-my-plate",
  // HW-16: Close the day (W53), what's still open at day's end; new, replaces nothing.
  "close-day",
  // HW-13: Up next (W02), the next meeting or task; new, replaces nothing.
  "up-next",
  // HW-22: People to reach (W21); "needs-attention" and "reconnect" merge into it.
  "people-to-reach",
  // HW-25: Catch up (W50), chat waiting for you; replaces "chat".
  "catch-up",
  // HW-36: Recent notes (W33), Notes' recently touched notes; replaces "notes".
  "recent-notes",
  // HW-30: Hub (W19), the heart of a scoped page; "pinned" is its smallest size.
  "hub",
  // HW-43: Time (W11), tracked time over the last 7 days; replaces "timetracking".
  "time",
  // HW-47: Getting started (W51), the first Home's setup steps; new, replaces nothing.
  "getting-started",
  // HW-48: Project progress (W25), one project's open against done; new, replaces nothing.
  "project-progress",
  // HW-53: Pinned note (W32), one note's content with tickable checklists; new.
  "pinned-note",
  // HW-52: Month (W04), this month with busy days marked; new, replaces nothing.
  "month",
  // HW-51: Agenda (W03), the next seven days of your calendar; new, replaces nothing.
  "agenda",
] as const;

export type WidgetType = (typeof WIDGET_TYPES)[number];

declare const unknownKind: unique symbol;

/**
 * A widget kind this client doesn't know: a newer client saved it. It stays in
 * the layout untouched (never dropped, or last-write-wins would erase it) and
 * draws a quiet "Update Moduo" tile. Branded so a plain string never passes as
 * one: only the sanitizer makes them, and `isKnownKind` narrows them away.
 */
export type UnknownWidgetKind = string & { readonly [unknownKind]: true };

/** What a placed widget's `type` holds: a kind this client knows, or one it keeps for a newer client. */
export type WidgetKind = WidgetType | UnknownWidgetKind;

/** One placed widget on a page. `config` is opaque to the engine — passed through untouched. */
export interface WidgetInstance {
  id: string;
  type: WidgetKind;
  size: WidgetSize;
  /** Column of the top-left cell, 0…GRID_COLS-1. */
  x: number;
  /** Row of the top-left cell, 0…GRID_ROWS-1. */
  y: number;
  config: Record<string, unknown>;
  /**
   * Room for stacks (H9: several widgets cycling in one slot). Unused until
   * stacks are built; kept through load and save so a newer client's stack survives.
   */
  stack?: Record<string, unknown>[];
}

/** What a page can be scoped to (H6 b). Scoped widgets follow it (HW-6). */
export const PAGE_SCOPE_KINDS = ["project", "client", "person", "tag"] as const;
export type PageScopeKind = (typeof PAGE_SCOPE_KINDS)[number];

declare const unknownScopeKind: unique symbol;

/** A scope kind this client doesn't know (a newer client saved it): kept, never followed. */
export type UnknownScopeKind = string & { readonly [unknownScopeKind]: true };

/**
 * What a page is about (HW-6). `client` is a contact or a company (`entity`
 * says which); `person` is a workspace member; `project` is a Tasks project
 * (a bucket); `tag` is a workspace tag.
 */
export interface PageScope {
  kind: PageScopeKind | UnknownScopeKind;
  id: string;
  /** The scope's name when it was picked: the page's name until it's renamed (H7 b). */
  label?: string;
  /** For a client: a contact or a company. */
  entity?: "contact" | "company";
}

/**
 * A page's "when" rule (H36 b), stored as an open object so a newer client's
 * rule survives this one (kept, never matched). The shapes this client reads
 * (`engine/pages.ts`, `readWhen`):
 * - `{ kind: "times", days: [1…7] (Monday is 1), from: "HH:MM", to: "HH:MM" }`;
 * - `{ kind: "status", status: "focusing" | "meeting" }`.
 */
export type PageWhen = Record<string, unknown>;

/** One page of the dashboard. A dashboard always has ≥1 page (edge case). */
export interface DashboardPage {
  id: string;
  /** The page's name (H7 b: names on demand). */
  name?: string;
  /** A project, client, person or tag the page follows (H6 b). */
  scope?: PageScope;
  /** When Home opens on this page (H36 b). */
  when?: PageWhen;
  widgets: WidgetInstance[];
}

/** The whole persisted layout for one user+workspace. `version` gates migrations (v1 converts on read). */
export interface DashboardLayout {
  version: typeof LAYOUT_VERSION;
  pages: DashboardPage[];
}

/** A cell rectangle in grid units. The engine's working currency. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

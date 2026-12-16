// The shared store's tables (`WorkspaceStore`, store.ts), and which of them a
// lane hint names (DP-6).

import type { SyncTableName } from "./types";

/**
 * Every table the store keeps, in read order. `delta`: read as changes since
 * a cursor; else read whole. `phase` 2 waits for the open tasks to show.
 * TV-D10's tables join here (areas, sections, sessions, reminders, waiting,
 * teams, team members): each has `workspace_id`, `updated_at`, `deleted_at`.
 */
export const SYNC_TABLES: readonly { name: SyncTableName; delta: boolean; phase: 1 | 2 }[] = [
  // Read whole every time: small, and what you can see of them changes with
  // sharing, which bumps no stamp (a project shared with you, an area that
  // shows because one of its projects does: TV-D10's `areas__visible`). A
  // change in the projects you see runs the access check at once, which
  // brings (or drops) the delta tables' rows of those projects.
  { name: "buckets", delta: false, phase: 1 },
  { name: "areas", delta: false, phase: 1 },
  { name: "teams", delta: false, phase: 1 },
  { name: "teamMembers", delta: false, phase: 1 },
  // TV-U8: who may read a shared view moves with project sharing and
  // membership, which bump no stamp; small, so read whole.
  { name: "views", delta: false, phase: 1 },
  // Hard deletes: stamped and tombstoned since TV-D11b's migration, so they
  // delta too; a database without it answers whole (`whole`).
  { name: "queue", delta: true, phase: 1 },
  { name: "tagLinks", delta: true, phase: 1 },
  { name: "relations", delta: true, phase: 1 },
  // Deltas; the access check covers what sharing shows or hides.
  { name: "statuses", delta: true, phase: 1 },
  { name: "sections", delta: true, phase: 1 },
  { name: "tasks", delta: true, phase: 1 },
  { name: "tags", delta: true, phase: 1 },
  { name: "completions", delta: true, phase: 2 },
  { name: "comments", delta: true, phase: 2 },
  { name: "sessions", delta: true, phase: 2 },
  { name: "reminders", delta: true, phase: 2 },
  { name: "waiting", delta: true, phase: 2 },
  // TV-D16: the access check drops a session its person stops sharing.
  { name: "agentSessions", delta: true, phase: 2 },
  // AT-3: finished files (marks only), for the 📎 counts.
  { name: "attachments", delta: true, phase: 2 },
];

/**
 * The lanes of a hint (DP-6) that this store holds, in read order. An area
 * shows while one of its projects does (TV-D10's `areas__visible`), so a
 * project hint pulls areas too. Other modules' lanes (chat's, later) drop out.
 */
export function hintedLanes(named: readonly string[]): SyncTableName[] {
  return SYNC_TABLES.map((t) => t.name).filter(
    (n) => named.includes(n) || (n === "areas" && named.includes("buckets")),
  );
}

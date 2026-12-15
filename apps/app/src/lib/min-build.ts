// The minimum client build (TV-D8, REPLAN §6.7, specs/tasks-v3.md §Assumptions
// #9). The server keeps `app_settings.min_build`: the oldest app version that
// may still save. The app reads it at boot; below it the app shows "Update
// Moduo" and runs read-only, so the next schema change doesn't have to keep a
// shim for builds that can't know about it. TV-D7 is the first to raise it.
//
// Read-only is enforced where every write leaves the app: the Supabase
// client's fetch (`readOnlyFetch`). Sign-in, reads and Edge Functions pass; a
// write gets a 403 whose message says why, so whatever made it shows that
// message the way it shows any refused save.

import { useSyncExternalStore } from "react";

/** The words a refused save shows. */
export const READ_ONLY_MESSAGE =
  "This version of Moduo is too old to save changes. Update Moduo to keep working.";

/** `1.4.2`, `v1.4.2`, `1.4.2-beta.1` → [1, 4, 2]; anything else → null. */
export function parseVersion(input: string | null | undefined): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec((input ?? "").trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * Is `current` older than `minimum`? Unreadable versions never hold anyone
 * back (a bad setting must not lock everyone out).
 */
export function isBelowMinimum(current: string, minimum: string | null | undefined): boolean {
  const a = parseVersion(current);
  const b = parseVersion(minimum);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! < b[i]!;
  }
  return false;
}

// ── The app-wide state ─────────────────────────────────────────────────────────

export type MinBuildState = {
  /** True once a check has found this build below the minimum. */
  readOnly: boolean;
  /** The minimum the server asked for, when known. */
  minimum: string | null;
  /** This build's version. */
  current: string | null;
};

let state: MinBuildState = { readOnly: false, minimum: null, current: null };
const listeners = new Set<() => void>();

/** Which shell this build runs in. */
export type BuildPlatform = "web" | "desktop";

/**
 * Record what the server said. Until a check has run, nothing is held back.
 *
 * Only the desktop app can be too old: it updates when someone installs the
 * update. The web app is whatever was last deployed (a reload fetches it), and
 * its version string follows a different branch's VERSION than an installed
 * desktop's, so a minimum meant for desktop must never lock the web app.
 */
export function applyMinBuild(
  minimum: string | null,
  current: string,
  platform: BuildPlatform,
): MinBuildState {
  const readOnly = platform === "desktop" && isBelowMinimum(current, minimum);
  state = { readOnly, minimum, current };
  for (const listener of listeners) listener();
  return state;
}

export function isReadOnlyBuild(): boolean {
  return state.readOnly;
}

export function getMinBuildState(): MinBuildState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The state for React (the "Update Moduo" banner). */
export function useMinBuild(): MinBuildState {
  return useSyncExternalStore(subscribe, getMinBuildState, getMinBuildState);
}

// ── Which requests are writes ──────────────────────────────────────────────────

/**
 * The RPCs that only read. Every other RPC counts as a write: a name can't say
 * which is which (`share_op_state` reads, `contact_merge` writes), so a new
 * RPC is held back in a read-only build until it's listed here. The list is
 * the client's read RPCs as the database marks them (STABLE, or volatile
 * without a write); `min-build.test.ts` fails when the client calls an RPC
 * this file hasn't classified.
 */
export const READ_RPCS: ReadonlySet<string> = new Set([
  // ANW-12: the Board widget's groups (Home).
  "anw_board",
  // ANW-18: a D.I.'s cloud fallback status (Settings → Delegated identity).
  "anw_cloud_trigger_status",
  // ANW-2: the workspace's D.I.s (Settings → Delegated identity).
  "anw_dis",
  "anw_di_hands_off",
  // ANW-14: your own D.I.s and what they hold (Settings → Export).
  "anw_export",
  // ANW-9: an item's pending proposals and one proposal's before → after (the task panel's line).
  "anw_item_proposals",
  "anw_calendar_proposals",
  "anw_proposal",
  // ANW-1: whether the workspace has ANW on.
  "anw_workspace_enabled",
  "anw_workspace_state_get",
  // AT-3: Settings → Storage's largest-files list.
  "attachments_largest",
  // AO-S1: onboarding's trial state and the workspace's seats.
  "billing_plan_state",
  "booking_google_connected",
  "calendar_busy_blocks",
  // CALR-15: the masked week.
  "calendar_events_visible",
  "calendar_preview_levels",
  "calendar_shared_with_me",
  "chat_caps_get",
  // CV-10: a message reference's chip and card, and an item's "Mentioned in" lines.
  "chat_conversations_for_item",
  // CV-14: the decisions an item shows.
  "chat_decisions_for_item",
  // CV-9: a conversation's Files view.
  "chat_files",
  // CV-19: ⌘K's Conversations by name.
  "chat_find_conversations",
  // Chat final, call 10: Forward's audience warning.
  "chat_forward_audience",
  // CV-13: whether capture from a linked channel files into its project.
  "chat_link_files_here",
  "chat_message_refs",
  // CV-3: the chat store's access check and its people.
  "chat_people",
  "chat_recently_deleted",
  // CV-19: ⌘K's Messages, Chat's Search and find in a conversation.
  "chat_search",
  "chat_key_readers",
  "chat_my_keys",
  "chat_sync_ids",
  "chat_unread_counts",
  "chat_catchup_open",
  // The switcher's and the dock's Catch up counts for the other workspaces.
  "chat_catchup_counts",
  "chat_workspace_enabled",
  // TX-8: the Email switches in Settings → Preferences.
  "email_prefs",
  "focus_claims",
  "links_suggest",
  "notes_list_unmaterialized",
  // NS-7: the notes list and a note's document pull.
  "notes_list_meta",
  "notes_pull",
  // GS-2: Notes' sidebar search (the global search contract).
  "notes__search",
  "notifications_list",
  // GS-3: ⌘K's one search (search_all merges every module's search).
  "search_all",
  // SN-15: the values of scoped Search's Notes, Calendar and Contacts chips.
  "search_filter_choices",
  // GS-8: ⌘K's Recent (what you opened last).
  "search_recents_list",
  "share_assign_preview",
  "share_defaults_get",
  "share_op_state",
  "storage_status",
  // DP-3: a Tasks catch-up or first-load phase, every lane in one read.
  "sync_pull",
  // TV-D16: a task's agent sessions (with your summary), and your share switch.
  "tasks_agent_sessions",
  "tasks_op_history",
  "templates_can_copy",
  "tasks_search",
  "tasks_time_report",
  "tasks_time_totals",
  "user_agent_work",
  // CV-6b: Settings → Preferences → Chat reads your chat settings; CV-7c: your quick reactions.
  "user_chat_prefs",
  // CV-17: teammates' "now" (statuses, do not disturb, Focusing).
  "chat_now",
  "user_time_region",
  // CV-18: the workspaces whose notifications you paused (the switcher).
  "workspace_notice_pauses",
  // MCPO-4: the consent screen reads an app's sign-in.
  "workspace_api_keys_oauth_request",
  // AO-12: my app connections by workspace, and a workspace's agents (K6).
  "workspace_api_keys_my_connections",
  "workspace_agent_connections",
]);

/**
 * Does this request change data? Reads, sign-in (`/auth/v1`), Edge Functions
 * and Realtime always pass; a table write, any RPC not in `READ_RPCS` and a
 * Storage upload or delete don't.
 */
export function isWriteRequest(method: string | undefined, url: string): boolean {
  const verb = (method ?? "GET").toUpperCase();
  if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS") return false;
  let path: string;
  try {
    path = new URL(url, "http://local").pathname;
  } catch {
    return false;
  }
  if (path.includes("/auth/v1/") || path.includes("/functions/v1/")) return false;
  const rpc = /\/rest\/v1\/rpc\/([^/?]+)/.exec(path);
  if (rpc) return !READ_RPCS.has(decodeURIComponent(rpc[1]!));
  if (path.includes("/rest/v1/")) return true;
  // A resumable (TUS) upload creates and appends to an object.
  if (path.includes("/storage/v1/upload/")) return true;
  if (path.includes("/storage/v1/object/")) {
    // Signed download links and listings are reads, even though they POST.
    return !/\/storage\/v1\/object\/(?:sign|list|info)\//.test(path);
  }
  return false;
}

/** The request's method and URL, whatever fetch was called with. */
function describe(input: RequestInfo | URL, init?: RequestInit): { method: string; url: string } {
  if (typeof input === "string") return { method: init?.method ?? "GET", url: input };
  if (input instanceof URL) return { method: init?.method ?? "GET", url: input.href };
  return { method: init?.method ?? input.method, url: input.url };
}

/** A fetch that refuses writes while this build is below the minimum. */
export function readOnlyFetch(
  base: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): typeof fetch {
  const guarded = (input: RequestInfo | URL, init?: RequestInit) => {
    if (state.readOnly) {
      const { method, url } = describe(input, init);
      if (isWriteRequest(method, url)) {
        return Promise.resolve(
          new Response(JSON.stringify({ message: READ_ONLY_MESSAGE, code: "MODUO_READ_ONLY" }), {
            status: 403,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
    }
    return base(input, init);
  };
  return guarded as typeof fetch;
}

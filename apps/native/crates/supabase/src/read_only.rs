//! The minimum client build (`min-build.ts`): below the server's minimum the app runs read-only.
//! Reads, sign-in and Edge Functions pass; a table write, an RPC not known to only read, and a
//! Storage upload or delete are refused with the web app's message before they leave the app.

/// The words a refused save shows.
pub const READ_ONLY_MESSAGE: &str =
    "This version of Moduo is too old to save changes. Update Moduo to keep working.";

/// This build's version (the repo's VERSION file at build time).
pub const BUILD_VERSION: &str = env!("MODUO_BUILD_VERSION");

/// `1.4.2`, `v1.4.2`, `1.4.2-beta.1` → [1, 4, 2]; anything else → None.
pub fn parse_version(input: &str) -> Option<[u64; 3]> {
    let s = input.trim();
    let s = s.strip_prefix('v').unwrap_or(s);
    let core = s.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let out = [
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    ];
    parts.next().is_none().then_some(out)
}

/// Is `current` older than `minimum`? Unreadable versions never hold anyone back.
pub fn is_below_minimum(current: &str, minimum: Option<&str>) -> bool {
    match (parse_version(current), minimum.and_then(parse_version)) {
        (Some(a), Some(b)) => a < b,
        _ => false,
    }
}

/// The RPCs that only read (`READ_RPCS` in min-build.ts); every other RPC counts as a write.
pub const READ_RPCS: &[&str] = &[
    "attachments_largest",
    "booking_google_connected",
    "calendar_busy_blocks",
    "calendar_events_visible",
    "calendar_preview_levels",
    "calendar_shared_with_me",
    "chat_caps_get",
    "chat_conversations_for_item",
    "chat_decisions_for_item",
    "chat_files",
    "chat_find_conversations",
    "chat_link_files_here",
    "chat_message_refs",
    "chat_people",
    "chat_recently_deleted",
    "chat_search",
    "chat_key_readers",
    "chat_my_keys",
    "chat_sync_ids",
    "chat_unread_counts",
    "chat_catchup_open",
    "chat_workspace_enabled",
    "focus_claims",
    "links_suggest",
    "notes_list_unmaterialized",
    "notes_list_meta",
    "notes_pull",
    "notes__search",
    "notifications_list",
    "search_all",
    "search_recents_list",
    "share_assign_preview",
    "share_defaults_get",
    "share_op_state",
    "storage_status",
    "tasks_agent_sessions",
    "tasks_op_history",
    "templates_can_copy",
    "tasks_search",
    "tasks_time_report",
    "tasks_time_totals",
    "user_agent_work",
    "user_chat_prefs",
    "now",
    "chat_now",
    "user_time_region",
    "workspace_notice_pauses",
    "workspace_api_keys_oauth_request",
];

/// Does this request change data?
pub fn is_write(method: &str, path: &str) -> bool {
    let verb = method.to_ascii_uppercase();
    if matches!(verb.as_str(), "GET" | "HEAD" | "OPTIONS") {
        return false;
    }
    if path.contains("/auth/v1/") || path.contains("/functions/v1/") {
        return false;
    }
    if let Some(at) = path.find("/rest/v1/rpc/") {
        let name = path[at + "/rest/v1/rpc/".len()..]
            .split(['/', '?'])
            .next()
            .unwrap_or("");
        return !READ_RPCS.contains(&name);
    }
    if path.contains("/rest/v1/") || path.contains("/storage/v1/upload/") {
        return true;
    }
    if let Some(at) = path.find("/storage/v1/object/") {
        let rest = &path[at + "/storage/v1/object/".len()..];
        return !(rest.starts_with("sign/")
            || rest.starts_with("list/")
            || rest.starts_with("info/"));
    }
    false
}

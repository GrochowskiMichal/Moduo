//! A task handle under the workspace's current key (`runtime.web.previews.ts`, MOD-28, NT-55): a
//! handle typed with an earlier key of the workspace means the same task under its current key.
//! The server lookup that uses it is the adapter's (`moduo_tasks_supabase::SupabaseTasks::resolve_handle`, NB-2).

/// The handle under the workspace's current key when it was typed with one of its earlier keys
/// (`handleWithCurrentKey`).
pub fn handle_with_current_key(
    pattern: &str,
    current_key: Option<&str>,
    aliases: &[String],
) -> String {
    let (Some(dash), Some(current)) = (pattern.find('-'), current_key.filter(|k| !k.is_empty()))
    else {
        return pattern.to_string();
    };
    let key = pattern[..dash].to_uppercase();
    if key == current || !aliases.iter().any(|a| a.to_uppercase() == key) {
        return pattern.to_string();
    }
    format!("{current}{}", &pattern[dash..])
}

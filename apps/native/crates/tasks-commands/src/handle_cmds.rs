//! A task handle's server lookup (`runtime.web.previews.ts` resolveHandle, MOD-28, NT-55): a deep
//! link to "MOD-142" that isn't loaded here asks the server which task it names. Copied from the web
//! app: the handle is read upper-case and must look like one ("mod 142" reads as "MOD-142", as the
//! app's search does); a handle typed with an earlier key of the workspace means the same task
//! under its current key; the answer is the `entities` row.
//!
//! The trap: a failed read is an error (asked again in 30 s), never "gone"; only the entities read
//! can fail the lookup (the workspace read falls back to the handle as typed, as the web app's).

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

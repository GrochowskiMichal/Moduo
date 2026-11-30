//! A task handle's server lookup (`runtime.web.previews.ts` resolveHandle, MOD-28, NT-55): a deep
//! link to "MOD-142" that isn't loaded here asks the server which task it names. Copied from the web
//! app: the handle is read upper-case and must look like one; a handle typed with an earlier key of
//! the workspace means the same task under its current key; the answer is the `entities` row.
//!
//! The trap: a failed read is an error (asked again in 30 s), never "gone"; only the entities read
//! can fail the lookup (the workspace read falls back to the handle as typed, as the web app's).

use moduo_tasks_store::store::ServerError;
use serde_json::Value;

use crate::ClientServer;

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

/// `/^[A-Z]{2,5}-\d{1,9}$/`.
fn looks_like_handle(typed: &str) -> bool {
    let Some((key, number)) = typed.split_once('-') else {
        return false;
    };
    (2..=5).contains(&key.len())
        && key.bytes().all(|b| b.is_ascii_uppercase())
        && (1..=9).contains(&number.len())
        && number.bytes().all(|b| b.is_ascii_digit())
}

fn text(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

impl ClientServer {
    /// The task a handle names in this workspace, None when nothing does.
    pub async fn resolve_handle(
        &self,
        ws: &str,
        handle: &str,
    ) -> Result<Option<String>, ServerError> {
        let typed = handle.trim().to_uppercase();
        if !looks_like_handle(&typed) {
            return Ok(None);
        }
        let row = self
            .client
            .from("workspaces")
            .select("task_key, task_key_aliases")
            .eq("id", ws)
            .limit(1)
            .fetch::<Value>()
            .await
            .ok()
            .and_then(|mut rows| rows.pop());
        let key = text(row.as_ref().and_then(|r| r.get("task_key")));
        let aliases: Vec<String> = row
            .as_ref()
            .and_then(|r| r.get("task_key_aliases"))
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        let current = handle_with_current_key(&typed, key.as_deref(), &aliases);
        let rows = self
            .client
            .from("entities")
            .select("entity_id")
            .eq("workspace_id", ws)
            .eq("entity_type", "task")
            .eq("handle", &current)
            .limit(1)
            .fetch::<Value>()
            .await?;
        Ok(rows.first().and_then(|r| text(r.get("entity_id"))))
    }
}

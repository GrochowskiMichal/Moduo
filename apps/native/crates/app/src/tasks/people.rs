//! The workspace's people for Tasks (NV-10, NV-12): who each assignee and comment author is, so a
//! row's avatar shows their initials, the Inbox says "from Ana" and a comment names its writer
//! (`listMembers`: `workspace_members` with `profiles(display_name)`, `withOwnName`). Read once
//! when a workspace's store opens; a failed read leaves the avatars on "?", never an error.

use std::collections::HashMap;

use moduo_supabase::Client;
use serde_json::Value;

use crate::tasks::engine::{Sink, TasksMsg};

/// The rows' people: user id and display name; your own row without a name reads as your email's
/// name ("dev" for dev@moduo.local).
pub fn people_of(rows: &[Value], me: &str, my_email: Option<&str>) -> HashMap<String, String> {
    rows.iter()
        .filter_map(|r| {
            let id = r.get("user_id")?.as_str()?.to_string();
            let name = r
                .get("profiles")
                .and_then(|p| p.get("display_name"))
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or_default()
                .to_string();
            Some((id, name))
        })
        .map(|(id, name)| {
            let name = if name.is_empty() && id == me {
                own_name(my_email).unwrap_or(name)
            } else {
                name
            };
            (id, name)
        })
        .collect()
}

fn own_name(email: Option<&str>) -> Option<String> {
    email
        .and_then(|e| e.trim().split('@').next())
        .map(|l| l.replace(['.', '_', '-'], " ").trim().to_string())
        .filter(|l| !l.is_empty())
}

/// Reads the workspace's members and posts them to the window.
pub async fn read(client: Client, user: String, workspace: String, sink: Sink) {
    let rows: Vec<Value> = client
        .from("workspace_members")
        .select("user_id,profiles(display_name)")
        .eq("workspace_id", &workspace)
        .fetch()
        .await
        .unwrap_or_default();
    sink.post(TasksMsg::People {
        user,
        workspace,
        rows,
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn names_come_from_profiles_and_yours_from_your_email() {
        let rows = vec![
            json!({"user_id": "u1", "profiles": {"display_name": ""}}),
            json!({"user_id": "u2", "profiles": {"display_name": "Ana Kowalska"}}),
            json!({"user_id": "u3", "profiles": null}),
        ];
        let p = people_of(&rows, "u1", Some("pat.morgan@moduo.local"));
        assert_eq!(p["u1"], "pat morgan");
        assert_eq!(p["u2"], "Ana Kowalska");
        assert_eq!(p["u3"], "");
    }
}

//! The workspace's people for the Tasks list (NV-10): who each assignee is, so a row's avatar shows
//! their initials and the Inbox says "from Ana" (`listMembers`: `workspace_members` with
//! `profiles(display_name)`, `withOwnName`); the detail pane takes them too, for comment authors
//! and subtask faces (NV-12). Read once per workspace; a failed read leaves the
//! avatars on "?", never an error.

use moduo_supabase::Client;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::project_panel::ProjectPanel;
use moduo_ui::gpui::{App, Entity};
use serde_json::Value;

use crate::tasks_frame::TasksConnection;

/// The rows' people: user id and display name; your own row without a name reads as your email's
/// name ("dev" for dev@moduo.local).
pub fn people_of(rows: &[Value], me: &str, my_email: Option<&str>) -> Vec<(String, String)> {
    let local = my_email
        .and_then(|e| e.trim().split('@').next())
        .map(|l| l.replace(['.', '_', '-'], " ").trim().to_string())
        .filter(|l| !l.is_empty());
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
            let name = match (&local, name.is_empty() && id == me) {
                (Some(l), true) => l.clone(),
                _ => name,
            };
            Some((id, name))
        })
        .collect()
}

async fn read(client: Client, workspace: String) -> Option<Vec<Value>> {
    client
        .from("workspace_members")
        .select("user_id,profiles(display_name)")
        .eq("workspace_id", &workspace)
        .fetch()
        .await
        .ok()
}

/// Reads the workspace's people and hands them to the list.
pub fn load(
    list: Entity<TaskList>,
    detail: Entity<moduo_tasks_ui::detail::TaskDetail>,
    workspace: String,
    me: String,
    cx: &mut App,
) {
    let Some(conn) = cx.try_global::<TasksConnection>().cloned() else {
        return;
    };
    let email = conn.auth.session().and_then(|s| s.user.email);
    let task = crate::runtime::spawn_io(cx, read(conn.client, workspace));
    cx.spawn(async move |cx| {
        if let Some(rows) = task.await {
            let people = people_of(&rows, &me, email.as_deref());
            cx.update(|cx| {
                detail.update(cx, |d, cx| d.set_people(people.clone(), cx));
                list.update(cx, |l, cx| l.set_people(people, cx))
            });
        }
    })
    .detach();
}

/// The list's "+ Add section" opens the project's new-section field.
pub fn wire(list: &Entity<TaskList>, project: &Entity<ProjectPanel>, cx: &mut App) {
    let project = project.downgrade();
    list.update(cx, |l, _| {
        l.on_add_section(move |w, cx| {
            project.update(cx, |p, cx| p.start_add(w, cx)).ok();
        })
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
        assert_eq!(
            people_of(&rows, "u1", Some("pat.morgan@moduo.local")),
            vec![
                ("u1".into(), "pat morgan".into()),
                ("u2".into(), "Ana Kowalska".into()),
                ("u3".into(), String::new()),
            ]
        );
    }
}

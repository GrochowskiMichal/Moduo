//! NF-27 (validator follow-up): member rows from before per-key permissions map as the web's
//! legacyPerms does, and a blank first name becomes "My workspace".

use moduo_app::workspaces::{map_workspace, Access, Module};

#[test]
fn legacy_member_rows_follow_the_web() {
    let row = |role: &str, notes: &str, tasks: &str| {
        serde_json::json!({"id": "w", "name": "W", "owner_id": "u-9",
            "workspace_members": [{"user_id": "u-1", "role": role, "permissions_notes": notes, "permissions_tasks": tasks}]})
    };
    let editor = map_workspace(&row("member", "write", "read"), "u-1").unwrap();
    assert_eq!(editor.access(Module::Notes), Access::Edit);
    assert_eq!(editor.access(Module::Tasks), Access::View);
    assert_eq!(
        editor.access(Module::Calendar),
        Access::View,
        "the tasks lane covers calendar"
    );
    assert_eq!(
        editor.access(Module::Chat),
        Access::Edit,
        "chat follows the role"
    );

    let viewer = map_workspace(&row("viewer", "write", "admin"), "u-1").unwrap();
    assert_eq!(
        viewer.access(Module::Notes),
        Access::View,
        "a viewer is capped at view"
    );
    assert_eq!(viewer.access(Module::Tasks), Access::View);
    assert_eq!(viewer.access(Module::Chat), Access::View);

    let admin_lane = map_workspace(&row("admin", "admin", "none"), "u-1").unwrap();
    assert_eq!(
        admin_lane.access(Module::Notes),
        Access::Edit,
        "never admin for a non-owner"
    );
    assert_eq!(
        admin_lane.visible_modules(),
        [Module::Notes, Module::Chat],
        "none hides tasks, calendar and contacts"
    );
}

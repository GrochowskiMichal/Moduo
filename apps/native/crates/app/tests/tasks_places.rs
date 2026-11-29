//! NT-14 review: where you left Tasks is remembered per person and workspace, a remembered project
//! that is gone falls back to the Inbox once the server answered, and a deleted project is neither
//! a place nor a rail row.
//!
//! The trap: one person's place leaks to another on the same device, or a soft-deleted project
//! stays openable because only the archived list was consulted.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use moduo_app::tasks_frame::TasksFrame;
use moduo_contracts::model::Bucket;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::rail::RailModel;
use moduo_ui::gpui::{self, AppContext as _, Entity, TestAppContext};

fn folder(name: &str) -> PathBuf {
    let dir =
        std::env::temp_dir().join(format!("moduo-tasks-places-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn bucket(id: &str, owner: &str, system: bool, deleted: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: owner.into(),
        name: id.into(),
        is_system: system,
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: "2026-10-11T10:00:00Z".into(),
        updated_at: "2026-10-11T10:00:00Z".into(),
        deleted_at: deleted.then(|| "2026-10-12T10:00:00Z".into()),
        color: None,
        archived_at: None,
        description: None,
    }
}

/// A server-read snapshot for this person, with these projects beside their Inbox.
fn loaded(user: &str, projects: Vec<Bucket>) -> Arc<Snapshot> {
    let mut buckets = vec![bucket("inbox-1", user, true, false)];
    buckets.extend(projects);
    Arc::new(Snapshot {
        user_id: user.into(),
        workspace_id: "w1".into(),
        loaded: true,
        from_cache: false,
        buckets: Arc::new(buckets),
        ..Snapshot::default()
    })
}

fn frame(cx: &mut TestAppContext, user: &str, dir: &Path) -> Entity<TasksFrame> {
    let (user, dir) = (user.to_string(), dir.to_path_buf());
    cx.new(|cx| TasksFrame::new_in(&user, "w1", Some(dir), cx))
}

#[gpui::test]
fn the_place_is_remembered_per_person_and_workspace(cx: &mut TestAppContext) {
    let dir = folder("keyed");
    let ola = frame(cx, "u-ola", &dir);
    ola.update(cx, |f, cx| {
        f.set_snapshot(
            loaded("u-ola", vec![bucket("p-1", "u-ola", false, false)]),
            cx,
        );
        f.pick("p-1", cx);
    });
    assert_eq!(ola.read_with(cx, |f, _| f.place()), "p-1");
    let saved = std::fs::read_to_string(dir.join("tasks-places.json")).unwrap();
    assert!(
        saved.contains("u-ola:w1"),
        "keyed by person and workspace: {saved}"
    );

    // Someone else on this device, same workspace: not Ola's place.
    let ben = frame(cx, "u-ben", &dir);
    ben.update(cx, |f, cx| {
        f.set_snapshot(
            loaded("u-ben", vec![bucket("p-1", "u-ola", false, false)]),
            cx,
        );
    });
    assert_ne!(ben.read_with(cx, |f, _| f.place()), "p-1");

    // Ola again: back where she left it.
    let again = frame(cx, "u-ola", &dir);
    again.update(cx, |f, cx| {
        f.set_snapshot(
            loaded("u-ola", vec![bucket("p-1", "u-ola", false, false)]),
            cx,
        );
    });
    assert_eq!(again.read_with(cx, |f, _| f.place()), "p-1");
}

#[gpui::test]
fn a_remembered_project_that_is_gone_falls_back_to_the_inbox(cx: &mut TestAppContext) {
    let dir = folder("gone");
    let ola = frame(cx, "u-ola", &dir);
    ola.update(cx, |f, cx| {
        f.set_snapshot(
            loaded("u-ola", vec![bucket("p-1", "u-ola", false, false)]),
            cx,
        );
        f.pick("p-1", cx);
    });
    let again = frame(cx, "u-ola", &dir);
    again.update(cx, |f, cx| f.set_snapshot(loaded("u-ola", vec![]), cx));
    assert_eq!(again.read_with(cx, |f, _| f.place()), "inbox");
}

#[gpui::test]
fn a_deleted_project_is_no_place_and_no_rail_row(cx: &mut TestAppContext) {
    let dir = folder("deleted");
    let ola = frame(cx, "u-ola", &dir);
    ola.update(cx, |f, cx| {
        f.set_snapshot(
            loaded("u-ola", vec![bucket("p-1", "u-ola", false, false)]),
            cx,
        );
        f.pick("p-1", cx);
    });
    let again = frame(cx, "u-ola", &dir);
    let snap = loaded("u-ola", vec![bucket("p-1", "u-ola", false, true)]);
    again.update(cx, |f, cx| f.set_snapshot(snap.clone(), cx));
    assert_eq!(again.read_with(cx, |f, _| f.place()), "inbox");
    let rail = RailModel::of(&snap);
    assert!(
        rail.loose
            .iter()
            .chain(rail.areas.iter().flat_map(|a| a.projects.iter()))
            .all(|p| p.id != "p-1"),
        "a deleted project has no rail row"
    );
}

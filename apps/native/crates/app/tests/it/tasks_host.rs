//! Tasks mounted in the window: the module in the panels, the bottom bar's triage, links by id,
//! edit rights, and a store's Undo toast.

use crate::support;

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use moduo_app::tasks::engine::StoreEvent;
use moduo_app::tasks::open::OpenEntity;
use moduo_app::workspaces::Access;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::TasksHost as _;
use support::*;

fn bucket(id: &str, name: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: "u-1".into(),
        name: name.into(),
        is_system: system,
        group: None,
        position: "a".into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn task(id: &str, bucket: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: bucket.into(),
        title: format!("Task {id}"),
        position: id.into(),
        ..Task::default()
    }
}

fn snapshot() -> Arc<Snapshot> {
    Arc::new(
        Snapshot {
            workspace_id: "w1".into(),
            user_id: "u-1".into(),
            loaded: true,
            rest_loaded: true,
            tasks: Table::from(vec![
                task("t1", "b1"),
                task("t2", "b1"),
                task("i1", "inbox"),
            ]),
            buckets: Arc::new(vec![
                bucket("inbox", "Inbox", true),
                bucket("b1", "Acme", false),
            ]),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

#[test]
fn the_tasks_module_fills_the_panels() {
    let rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    assert!(shown(&rt, "rail"), "the rail in the left panel");
    assert!(shown(&rt, "tasks-center"), "the centre by place");
    assert!(
        label(&rt, "tasks-center").is_some_and(|l| l.starts_with("Place: ")),
        "the centre names its place"
    );
}

#[test]
fn a_viewer_sees_tasks_without_edit_rights() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::View)], (1280.0, 840.0));
    assert!(!*rt.state.tasks().ctx.can_edit);
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    assert!(*rt.state.tasks().ctx.can_edit);
}

#[test]
fn a_link_by_id_opens_the_task() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    rt.state.tasks().set_snapshot(snapshot());
    step(&mut rt);
    moduo_app::tasks::host::open_entity(&mut rt.state, OpenEntity::task("t2"));
    step(&mut rt);
    assert_eq!(rt.state.tasks().cursor(), Some("t2"));
}

#[test]
fn the_inbox_puts_triage_in_the_bottom_bar() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    rt.update(|s, _| {
        let t = s.tasks();
        t.set_snapshot(snapshot());
        t.act(|t| t.pick("inbox"));
        t.act(|t| t.select(Some("i1".into())));
    });
    step(&mut rt);
    assert_eq!(rt.state.tasks().place(), "inbox");
    assert!(shown(&rt, "bar-mode-accept"), "Accept in the bar");
}

#[test]
fn a_stores_undo_shows_a_toast() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    assert!(rt.state.toasts.is_empty());
    moduo_app::tasks::host::toast(
        &mut rt.state,
        StoreEvent::Undo {
            id: 7,
            label: "Task deleted".into(),
        },
    );
    step(&mut rt);
    assert!(!rt.state.toasts.is_empty(), "Task deleted · Undo");
}

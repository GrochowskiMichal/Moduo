//! NT-34 contract (AC14 its part): projects can be created, renamed in place, coloured, reordered
//! by drag, archived, deleted and restored from the rail; the Inbox can't be renamed, archived or
//! deleted. React: `bucket-rail.tsx` :246-673 (menus :933-1000, :1233-1272),
//! `archived-projects-view.tsx`, `delete-bucket-dialog.tsx`. NT-35's statuses editor and drift
//! triage (`statuses-dialog.tsx`, `drift-triage-dialog.tsx`). The project panel's part is in the
//! Detail tests.
//!
//! The trap: the rail reports what the person asked for (`RailIntent`); the owner runs the
//! commands and hands the rail the snapshot back, so a refused write never leaves the rail showing
//! it. Archive… and Delete project… ask first, inside the views.

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, ProjectStatus, Task};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::choices::Choices;
use moduo_tasks_ui::dialogs::OpenDialog;
use moduo_tasks_ui::intent::{ArchiveAnswer, RailIntent, StatusIntent, TasksIntent, TriageIntent};
use moduo_tasks_ui::rail::project_menu;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{TasksUi, UiRequest};
use moduo_ui::rune::TextEdit;

fn bucket(id: &str, name: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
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
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn ptask(id: &str, done: bool) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        status: if done {
            TaskStatus::Done
        } else {
            TaskStatus::Todo
        },
        status_category: Some(if done {
            TaskStatusCategory::Done
        } else {
            TaskStatusCategory::Todo
        }),
        ..Task::default()
    }
}

fn status(id: &str, name: &str, category: TaskStatusCategory, position: f64) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some("p1".into()),
        category,
        name: name.into(),
        position,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn snapshot(tasks: Vec<Task>, statuses: Vec<ProjectStatus>) -> Arc<Snapshot> {
    let mut old = bucket("p3", "Old site", false);
    old.archived_at = Some("2026-10-03T10:00:00.000Z".into());
    Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            buckets: Arc::new(vec![
                bucket("inbox", "Inbox", true),
                bucket("p1", "Acme", false),
                bucket("p2", "Website", false),
            ]),
            archived_buckets: Arc::new(vec![old]),
            tasks: Table::from(tasks),
            statuses: Arc::new(statuses),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

fn mount(s: Arc<Snapshot>) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(s);
    t.act(|t| t.pick("p1"));
    t.take_intents();
    t
}

fn pick(t: &mut TasksUi, choices: &Choices, id: &str) {
    let p = choices
        .find(id)
        .unwrap_or_else(|| panic!("{id} is in the menu"))
        .pick
        .clone()
        .expect("it does something");
    t.act(|t| p.run(t));
}

fn last(t: &mut TasksUi) -> TasksIntent {
    t.take_intents().pop().expect("an intent")
}

#[test]
fn create_rename_colour_reorder_archive_delete_restore() {
    let mut t = mount(snapshot(vec![], vec![]));

    // Create: New project, a name, Enter.
    t.act(|t| t.rail.start_new_project(&t.ctx, &mut t.out));
    t.rail.creating.as_mut().unwrap().edit = TextEdit::new("Launch");
    t.act(|t| t.rail.commit_new(&t.ctx, &mut t.out));
    assert_eq!(
        last(&mut t),
        TasksIntent::Rail(RailIntent::CreateProject {
            name: "Launch".into()
        })
    );

    // Rename in place.
    let menu = project_menu(&t, "p1");
    pick(&mut t, &menu, "rail-p1-rename");
    assert_eq!(
        t.take_focus().as_deref(),
        Some("rail-rename-p1"),
        "the row turns into a field"
    );
    t.rail.renaming.as_mut().unwrap().edit = TextEdit::new("Acme rebrand");
    t.act(|t| t.rail.commit_rename(&t.ctx, &mut t.out));
    assert_eq!(
        last(&mut t),
        TasksIntent::Rail(RailIntent::RenameProject {
            id: "p1".into(),
            name: "Acme rebrand".into()
        })
    );

    // Colour.
    pick(&mut t, &menu, "rail-p1-color-teal");
    assert_eq!(
        last(&mut t),
        TasksIntent::Rail(RailIntent::ColorProject {
            id: "p1".into(),
            color: Some("teal".into())
        })
    );

    // Reorder by drag: Website onto Acme lands before it.
    t.rail.start_drag("p2");
    t.act(|t| t.rail.drop_project(Some("p1"), &t.ctx, &mut t.out));
    match last(&mut t) {
        TasksIntent::Rail(RailIntent::ReorderProject { id, order, .. }) => {
            assert_eq!(id, "p2");
            assert_eq!(order, vec!["p2".to_string(), "p1".to_string()]);
        }
        other => panic!("expected a reorder, got {other:?}"),
    }
    let drawn: Vec<&str> = t.rail.model.loose.iter().map(|p| p.id.as_str()).collect();
    assert_eq!(drawn, ["p2", "p1"], "the rail draws the new order at once");

    // Archive: no open work, so it archives at once and keeps nothing to ask.
    pick(&mut t, &menu, "rail-p1-archive");
    assert_eq!(
        last(&mut t),
        TasksIntent::Archive {
            project_id: "p1".into(),
            answer: ArchiveAnswer::Keep
        }
    );
    assert!(!t.dialogs.archive.is_open());

    // Delete asks first, then sends.
    let menu2 = project_menu(&t, "p2");
    pick(&mut t, &menu2, "rail-p2-delete");
    assert!(
        t.take_intents().is_empty(),
        "nothing is written before the answer"
    );
    assert_eq!(t.dialogs.delete.title, "Delete “Website”?");
    assert_eq!(
        t.dialogs.delete.said,
        "It has no tasks. Restore it from Recently deleted within 30 days."
    );
    t.act(|t| t.dialogs.delete.confirm(&mut t.out));
    assert_eq!(
        last(&mut t),
        TasksIntent::Rail(RailIntent::DeleteProject { id: "p2".into() })
    );

    // The Inbox can't be renamed, archived or deleted.
    let inbox = project_menu(&t, "inbox");
    for item in [
        "rail-inbox-rename",
        "rail-inbox-archive",
        "rail-inbox-delete",
    ] {
        assert!(inbox.find(item).is_none(), "{item}");
    }

    // Restore from Archived.
    t.rail.toggle_archived();
    assert_eq!(
        t.ctx.snapshot.archived_buckets[0].id, "p3",
        "the archived project is listed"
    );
    t.act(|t| t.rail.unarchive("p3", &t.ctx, &mut t.out));
    assert_eq!(
        last(&mut t),
        TasksIntent::Rail(RailIntent::UnarchiveProject { id: "p3".into() })
    );
}

#[test]
fn archive_asks_wont_do_move_keep_for_open_work() {
    let mut t = mount(snapshot(
        vec![ptask("t1", false), ptask("t2", false), ptask("t3", true)],
        vec![],
    ));
    t.act(|t| {
        t.out
            .request(UiRequest::OpenDialog(OpenDialog::Archive("p1".into())))
    });
    let a = &t.dialogs.archive;
    assert!(a.is_open());
    assert_eq!(a.title(), "Archive “Acme”?");
    assert_eq!(a.count_line(), "2 open tasks — Won’t do · Move · Keep");
    assert_eq!(
        a.others,
        vec![("p2".to_string(), "Website".to_string())],
        "never the Inbox"
    );

    // Cancel writes nothing.
    t.act(|t| t.dialogs.archive.answer(ArchiveAnswer::Cancel, &mut t.out));
    assert!(t.take_intents().is_empty() && !t.dialogs.archive.is_open());

    // Move needs a project picked.
    t.act(|t| {
        t.out
            .request(UiRequest::OpenDialog(OpenDialog::Archive("p1".into())))
    });
    t.dialogs.archive.start_move();
    t.act(|t| t.dialogs.archive.confirm_move(&mut t.out));
    assert!(t.take_intents().is_empty(), "no project picked yet");
    t.dialogs.archive.pick_target("p2");
    t.act(|t| t.dialogs.archive.confirm_move(&mut t.out));
    assert_eq!(
        last(&mut t),
        TasksIntent::Archive {
            project_id: "p1".into(),
            answer: ArchiveAnswer::Move("p2".into())
        }
    );
}

#[test]
fn statuses_editor_add_rename_reorder_within_a_category_delete_with_a_replacement() {
    use TaskStatusCategory::*;
    let set = vec![
        status("s-backlog", "Backlog", Backlog, 1.0),
        status("s-todo", "To do", Todo, 1.0),
        status("s-next", "Next", Todo, 2.0),
        status("s-doing", "Doing", InProgress, 1.0),
        status("s-done", "Done", Done, 1.0),
        status("s-wont", "Won’t do", WontDo, 1.0),
    ];
    let mut t = mount(snapshot(vec![], set));
    t.act(|t| {
        t.out
            .request(UiRequest::OpenDialog(OpenDialog::Statuses("p1".into())))
    });
    assert_eq!(t.dialogs.statuses.title(), "Statuses · Acme");
    let sent = |i| TasksIntent::Status {
        project_id: Some("p1".into()),
        intent: i,
    };

    t.act(|t| t.dialogs.statuses.start_add(Todo, &t.ctx, &mut t.out));
    t.dialogs.statuses.adding.as_mut().unwrap().1 = TextEdit::new("Later");
    t.act(|t| t.dialogs.statuses.commit_add(&t.ctx, &mut t.out));
    assert_eq!(
        last(&mut t),
        sent(StatusIntent::Create {
            category: Todo,
            name: "Later".into()
        })
    );

    *t.dialogs.statuses.names.get_mut("s-next").unwrap() = TextEdit::new("Up next");
    t.act(|t| {
        t.dialogs
            .statuses
            .commit_rename("s-next", &t.ctx, &mut t.out)
    });
    assert_eq!(
        last(&mut t),
        sent(StatusIntent::Rename {
            id: "s-next".into(),
            name: "Up next".into()
        })
    );

    // Up within its category: first there (after nothing).
    t.act(|t| t.dialogs.statuses.move_up("s-next", &t.ctx, &mut t.out));
    assert_eq!(
        last(&mut t),
        sent(StatusIntent::Move {
            id: "s-next".into(),
            after: None
        })
    );

    // Delete: its tasks go to the category's first other status (the server's replacement).
    t.act(|t| t.dialogs.statuses.delete("s-next", &t.ctx, &mut t.out));
    assert_eq!(
        last(&mut t),
        sent(StatusIntent::Delete {
            id: "s-next".into()
        })
    );

    // A category always keeps one status.
    t.act(|t| t.dialogs.statuses.delete("s-doing", &t.ctx, &mut t.out));
    assert!(
        t.take_intents().is_empty(),
        "the last status of a category can't be deleted"
    );
    let doing = t
        .dialogs
        .statuses
        .statuses
        .iter()
        .find(|s| s.id == "s-doing")
        .unwrap()
        .clone();
    assert_eq!(
        t.dialogs.statuses.delete_label(&doing),
        "A category always keeps one status"
    );
}

#[test]
fn drift_triage_lists_what_needs_a_decision() {
    let mut a = ptask("t1", false);
    a.scheduled_at = Some("2026-10-07T09:00:00.000Z".into());
    let mut b = ptask("t2", false);
    b.scheduled_at = Some("2026-10-08T15:00:00.000Z".into());
    let mut t = mount(snapshot(vec![a, b, ptask("t3", false)], vec![]));
    t.act(|t| {
        t.out
            .request(UiRequest::OpenDialog(OpenDialog::Triage("p1".into())))
    });
    let tr = &t.dialogs.triage;
    assert_eq!(tr.title(), "Acme · 2 drifted");
    assert_eq!(tr.all(), ["t1", "t2"]);
    let all = tr.all();
    t.act(|t| {
        t.dialogs
            .triage
            .send(TriageIntent::Ignore { ids: all }, &t.ctx, &mut t.out)
    });
    assert_eq!(
        last(&mut t),
        TasksIntent::Triage(TriageIntent::Ignore {
            ids: vec!["t1".into(), "t2".into()]
        })
    );
    t.act(|t| {
        let i = TriageIntent::Reschedule {
            ids: vec!["t2".into()],
            days: 1,
        };
        t.dialogs.triage.send(i, &t.ctx, &mut t.out)
    });
    assert_eq!(
        last(&mut t),
        TasksIntent::Triage(TriageIntent::Reschedule {
            ids: vec!["t2".into()],
            days: 1
        })
    );
    t.act(|t| {
        t.dialogs
            .triage
            .send(TriageIntent::Close, &t.ctx, &mut t.out)
    });
    assert!(!t.dialogs.triage.is_open() && t.take_intents().is_empty());
}

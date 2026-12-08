//! The Tasks dialogs drawn headless (old `projects.rs` statuses/triage, `misc.rs` welcome, the
//! app's archive and delete confirms, `export_menu.rs`): each opens with its title and its
//! buttons, and its buttons send what the model sends.

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, ProjectStatus, Task};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory, TasksRole};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::dialogs::{dialogs_view, export::export_menu_view, OpenDialog};
use moduo_tasks_ui::intent::{
    ArchiveAnswer, RailIntent, StatusIntent, TasksIntent, TriageIntent, WelcomeIntent,
};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{TasksHost, TasksUi, UiRequest};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};

struct Host {
    t: TasksUi,
    ran: Vec<TasksIntent>,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }

    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

fn view(s: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = rune::col().child(rune::row().child(export_menu_view::<Host>(&s.t, &mut ov)));
    dialogs_view::<Host>(&s.t, &mut ov);
    root(body, ov)
}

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

fn ptask(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        status: TaskStatus::Todo,
        status_category: Some(TaskStatusCategory::Todo),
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
            tasks: Table::from(tasks),
            statuses: Arc::new(statuses),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

fn mount(snap: Arc<Snapshot>, open: Option<OpenDialog>) -> Runtime<Host> {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(snap);
    t.act(|t| t.pick("p1"));
    if let Some(d) = open {
        t.act(|t| t.out.request(UiRequest::OpenDialog(d)));
    }
    t.take_intents();
    let mut rt = Runtime::new(
        Host { t, ran: Vec::new() },
        view,
        (1280.0, 900.0),
        Env::new(true, 2.0),
    );
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<Host>) {
    for _ in 0..40 {
        rt.frame(1.0 / 60.0);
    }
}

fn live(rt: &Runtime<Host>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

fn shown(rt: &Runtime<Host>, key: &str) -> bool {
    live(rt, key).is_some()
}

fn label(rt: &Runtime<Host>, key: &str) -> Option<String> {
    live(rt, key).and_then(|e| e.label)
}

fn click(rt: &mut Runtime<Host>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

fn press(rt: &mut Runtime<Host>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    settle(rt);
}

fn typed(rt: &mut Runtime<Host>, text: &str) {
    rt.key(KeyEvent::from(Key::Text(text.into())));
    settle(rt);
}

fn statuses() -> Vec<ProjectStatus> {
    use TaskStatusCategory::*;
    vec![
        status("s-backlog", "Backlog", Backlog, 1.0),
        status("s-todo", "To do", Todo, 1.0),
        status("s-next", "Next", Todo, 2.0),
        status("s-doing", "Doing", InProgress, 1.0),
        status("s-done", "Done", Done, 1.0),
        status("s-wont", "Won’t do", WontDo, 1.0),
    ]
}

#[test]
fn nothing_open_draws_no_dialog() {
    let rt = mount(snapshot(vec![], vec![]), None);
    assert!(!shown(&rt, "statuses-dialog"));
    assert!(!shown(&rt, "project-archive"));
    assert!(shown(&rt, "view-export-btn"), "the ⋯ stays in place");
}

#[test]
fn statuses_dialog_add_rename_move_delete() {
    let mut rt = mount(
        snapshot(vec![], statuses()),
        Some(OpenDialog::Statuses("p1".into())),
    );
    assert_eq!(
        label(&rt, "statuses-dialog").as_deref(),
        Some("Statuses · Acme")
    );
    assert_eq!(
        label(&rt, "statuses-title").as_deref(),
        Some("Statuses · Acme")
    );
    for key in [
        "statuses-cat-backlog",
        "statuses-cat-todo",
        "statuses-cat-in_progress",
        "statuses-cat-done",
        "statuses-cat-wont_do",
        "status-s-next-name",
        "statuses-add-todo",
        "statuses-done",
    ] {
        assert!(shown(&rt, key), "{key} is drawn");
    }

    click(&mut rt, "statuses-add-todo");
    assert!(
        shown(&rt, "statuses-new-todo"),
        "the add field replaces the button"
    );
    typed(&mut rt, "Later");
    press(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Status {
            project_id: Some("p1".into()),
            intent: StatusIntent::Create {
                category: TaskStatusCategory::Todo,
                name: "Later".into(),
            },
        })
    );

    click(&mut rt, "status-s-next-name");
    press(&mut rt, Key::End);
    for _ in 0.."Next".len() {
        press(&mut rt, Key::Backspace);
    }
    typed(&mut rt, "Up next");
    press(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Status {
            project_id: Some("p1".into()),
            intent: StatusIntent::Rename {
                id: "s-next".into(),
                name: "Up next".into(),
            },
        })
    );

    click(&mut rt, "status-s-next-up");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Status {
            project_id: Some("p1".into()),
            intent: StatusIntent::Move {
                id: "s-next".into(),
                after: None,
            },
        })
    );
    click(&mut rt, "status-s-next-delete");
    assert!(matches!(
        rt.state.ran.last(),
        Some(TasksIntent::Status {
            intent: StatusIntent::Delete { .. },
            ..
        })
    ));
    let before = rt.state.ran.len();
    click(&mut rt, "status-s-doing-delete");
    assert_eq!(
        rt.state.ran.len(),
        before,
        "a category keeps its last status"
    );
    assert_eq!(
        label(&rt, "status-s-doing-delete").as_deref(),
        Some("A category always keeps one status")
    );

    click(&mut rt, "statuses-done");
    assert!(!shown(&rt, "statuses-dialog"));
}

#[test]
fn drift_triage_lists_and_answers() {
    let mut a = ptask("t1");
    a.scheduled_at = Some("2026-10-07T09:00:00.000Z".into());
    let mut b = ptask("t2");
    b.scheduled_at = Some("2026-10-08T15:00:00.000Z".into());
    let mut rt = mount(
        snapshot(vec![a, b, ptask("t3")], vec![]),
        Some(OpenDialog::Triage("p1".into())),
    );
    assert_eq!(
        label(&rt, "triage-title").as_deref(),
        Some("Acme · 2 drifted")
    );
    assert_eq!(label(&rt, "triage-t1").as_deref(), Some("Task t1"));
    assert!(shown(&rt, "triage-t2"));
    assert!(!shown(&rt, "triage-t3"), "only drifted tasks");
    click(&mut rt, "triage-all-ignore");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Triage(TriageIntent::Ignore {
            ids: vec!["t1".into(), "t2".into()]
        }))
    );
    click(&mut rt, "triage-t2-tomorrow");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Triage(TriageIntent::Reschedule {
            ids: vec!["t2".into()],
            days: 1
        }))
    );
    click(&mut rt, "triage-done");
    assert!(!shown(&rt, "drift-triage"));
}

#[test]
fn archive_asks_wont_do_move_keep() {
    let mut rt = mount(
        snapshot(vec![ptask("t1"), ptask("t2")], vec![]),
        Some(OpenDialog::Archive("p1".into())),
    );
    assert_eq!(
        label(&rt, "project-archive").as_deref(),
        Some("Archive “Acme”?")
    );
    assert_eq!(
        label(&rt, "project-archive-count").as_deref(),
        Some("2 open tasks — Won’t do · Move · Keep")
    );
    for key in [
        "project-archive-cancel",
        "project-archive-wont-do",
        "project-archive-move",
        "project-archive-keep",
    ] {
        assert!(shown(&rt, key), "{key}");
    }
    click(&mut rt, "project-archive-move");
    assert!(
        shown(&rt, "project-archive-to-p2"),
        "the other live project"
    );
    assert!(!shown(&rt, "project-archive-to-inbox"), "never the Inbox");
    click(&mut rt, "project-archive-move-confirm");
    assert!(rt.state.ran.is_empty(), "Move needs a project picked");
    click(&mut rt, "project-archive-to-p2");
    click(&mut rt, "project-archive-move-confirm");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Archive {
            project_id: "p1".into(),
            answer: ArchiveAnswer::Move("p2".into()),
        })
    );
    assert!(!shown(&rt, "project-archive"));
}

#[test]
fn archive_cancel_writes_nothing() {
    let mut rt = mount(
        snapshot(vec![ptask("t1")], vec![]),
        Some(OpenDialog::Archive("p1".into())),
    );
    click(&mut rt, "project-archive-cancel");
    assert!(rt.state.ran.is_empty());
    assert!(!shown(&rt, "project-archive"));
}

#[test]
fn delete_project_asks_then_deletes() {
    let mut rt = mount(
        snapshot(vec![ptask("t1")], vec![]),
        Some(OpenDialog::DeleteProject("p1".into())),
    );
    assert_eq!(
        label(&rt, "project-delete").as_deref(),
        Some("Delete “Acme”?")
    );
    assert!(shown(&rt, "project-delete-cancel") && shown(&rt, "project-delete-action"));
    click(&mut rt, "project-delete-cancel");
    assert!(rt.state.ran.is_empty(), "Cancel writes nothing");
    assert!(!shown(&rt, "project-delete"));

    rt.update(|s, _| {
        let t = &mut s.t;
        t.act(|t| {
            t.out
                .request(UiRequest::OpenDialog(OpenDialog::DeleteProject(
                    "p1".into(),
                )))
        });
    });
    settle(&mut rt);
    click(&mut rt, "project-delete-action");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Rail(RailIntent::DeleteProject {
            id: "p1".into()
        }))
    );
    assert!(!shown(&rt, "project-delete"));
}

#[test]
fn welcome_role_then_basics_then_steps() {
    let mut rt = mount(
        snapshot(vec![], vec![]),
        Some(OpenDialog::Welcome {
            role_answered: false,
        }),
    );
    assert!(shown(&rt, "tasks-welcome"));
    assert_eq!(
        label(&rt, "tasks-welcome-dialog").as_deref(),
        Some("Welcome to Tasks")
    );
    assert_eq!(
        label(&rt, "welcome-role-developer").as_deref(),
        Some("Software"),
        "the role question comes first"
    );
    click(&mut rt, "welcome-role-developer");
    assert_eq!(
        rt.state.ran,
        vec![TasksIntent::Welcome(WelcomeIntent::ChooseRole(Some(
            TasksRole::Developer
        )))]
    );
    assert!(shown(&rt, "welcome-explore") && shown(&rt, "welcome-learn"));
    click(&mut rt, "welcome-learn");
    assert_eq!(
        label(&rt, "welcome-progress").as_deref(),
        Some("Step 1 of 3")
    );
    click(&mut rt, "welcome-back");
    assert!(
        shown(&rt, "welcome-learn"),
        "Back from the first step: the basics"
    );
    click(&mut rt, "welcome-learn");
    click(&mut rt, "welcome-next");
    click(&mut rt, "welcome-next");
    assert_eq!(label(&rt, "welcome-next").as_deref(), Some("Done"));
    click(&mut rt, "welcome-next");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Welcome(WelcomeIntent::Close)),
        "Done closes it"
    );
    assert!(!shown(&rt, "tasks-welcome"));
}

#[test]
fn welcome_skip_answers_none() {
    let mut rt = mount(
        snapshot(vec![], vec![]),
        Some(OpenDialog::Welcome {
            role_answered: false,
        }),
    );
    click(&mut rt, "welcome-skip");
    assert_eq!(
        rt.state.ran,
        vec![TasksIntent::Welcome(WelcomeIntent::ChooseRole(None))]
    );
    click(&mut rt, "welcome-close");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Welcome(WelcomeIntent::Close))
    );
}

#[test]
fn export_menu_offers_save_csv_and_time_report() {
    let mut rt = mount(snapshot(vec![ptask("t1")], vec![]), None);
    assert_eq!(
        label(&rt, "view-export-btn").as_deref(),
        Some("More view options")
    );
    click(&mut rt, "view-export-btn");
    for key in ["view-export-save", "view-export-csv", "view-time-report"] {
        assert!(shown(&rt, key), "{key} is in the menu");
    }
    click(&mut rt, "view-export-csv");
    assert!(
        matches!(rt.state.ran.last(), Some(TasksIntent::Export(_))),
        "the CSV goes to the app"
    );
}

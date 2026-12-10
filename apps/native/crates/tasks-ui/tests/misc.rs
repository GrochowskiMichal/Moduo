//! NT-49 contract, the rail's agent's part: the view's ⋯ exports what it shows as CSV
//! (`view-export-menu.tsx`, `list-export.ts`); the welcome shows once (`use-tasks-welcome.ts`,
//! `onboarding.ts` `welcomeDecision`). Recently deleted and the full page are tested with their
//! own surfaces.

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::{TaskStatusCategory, TasksRole};
use moduo_tasks_core::list_export::ListExportContext;
use moduo_tasks_core::onboarding::{
    marks_seen, should_show_welcome, welcome_decision, WelcomeDecision, WelcomeGate,
};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::dialogs::export::csv_intent;
use moduo_tasks_ui::dialogs::{export_choices, OpenDialog, WelcomeStep};
use moduo_tasks_ui::intent::{ExportIntent, TasksIntent, WelcomeIntent};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{TasksUi, UiRequest};

fn bucket() -> Bucket {
    Bucket {
        id: "b1".into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Acme rebrand".into(),
        is_system: false,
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

fn task(i: usize) -> Task {
    Task {
        id: format!("t{i}"),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: format!("Task number {i}"),
        position: format!("{i:010}"),
        ..Task::default()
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

fn mount() -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            buckets: Arc::new(vec![bucket()]),
            tasks: Table::from(vec![task(1)]),
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.act(|_| {});
    t.take_intents();
    t
}

#[test]
fn export_writes_the_visible_list_as_csv() {
    let parent = Task {
        title: "Send the quote".into(),
        assignee_id: Some("u1".into()),
        due_on: Some("2026-10-16".into()),
        created_at: "2026-10-01T09:00:00Z".into(),
        ..task(1)
    };
    let child = Task {
        title: "Draft numbers".into(),
        parent_id: Some("t1".into()),
        status_category: Some(TaskStatusCategory::Done),
        completed_at: Some("2026-10-02T09:00:00Z".into()),
        created_at: "2026-10-01T09:00:00Z".into(),
        ..task(2)
    };
    // The view's order lists the subtask first: the export puts it under its parent.
    let visible = vec![Arc::new(child), Arc::new(parent)];
    let names = ListExportContext {
        project_name: Box::new(|_| "Acme rebrand".into()),
        assignee_name: Box::new(|id| id.map(|_| "Anna".into())),
        status_name: None,
        handle_of: None,
        tz: TimeZone::UTC,
    };
    let csv = "ID,Title,Status,Project,Parent,Assignee,Due,Priority,Estimate,Tracked hours,Created,Completed\r\n\
               t1,Send the quote,To do,Acme rebrand,,Anna,2026-10-16,,,,2026-10-01,\r\n\
               t2,Draft numbers,Done,Acme rebrand,Send the quote,,,,,,2026-10-01,2026-10-02\r\n";
    assert_eq!(
        csv_intent("Acme rebrand", &visible, &names),
        ExportIntent::Csv {
            file_name: "acme-rebrand.csv".into(),
            csv: csv.into()
        }
    );
}

#[test]
fn the_export_menu_follows_the_place() {
    let mut t = mount();
    t.act(|t| t.pick("b1"));
    assert_eq!(t.dialogs.export.title, "Acme rebrand");
    let menu = export_choices(&t);
    assert_eq!(
        menu.labels(),
        ["Save as view…", "Export view as CSV", "Time report"]
    );
    // "Time report" opens the report inside Tasks, on this project.
    let report = menu.find("view-time-report").unwrap().pick.clone().unwrap();
    t.act(|t| report.run(t));
    assert_eq!(
        t.time.report.as_ref().map(|r| r.project_id.as_str()),
        Some("b1")
    );
    let csv = menu.find("view-export-csv").unwrap().pick.clone().unwrap();
    t.act(|t| csv.run(t));
    match t.take_intents().pop() {
        Some(TasksIntent::Export(ExportIntent::Csv { file_name, .. })) => {
            assert_eq!(file_name, "acme-rebrand.csv")
        }
        other => panic!("expected a CSV, got {other:?}"),
    }
    let save = menu.find("view-export-save").unwrap().pick.clone().unwrap();
    t.act(|t| save.run(t));
    assert!(
        t.views.naming.is_some(),
        "Save as view… opens the name field under the views"
    );

    t.act(|t| t.pick("all"));
    assert_eq!(t.dialogs.export.title, "All");
    assert_eq!(
        export_choices(&t).labels(),
        ["Save as view…", "Export view as CSV"]
    );
}

#[test]
fn the_welcome_shows_once() {
    let fresh = WelcomeGate {
        prefs_ready: true,
        tasks_ready: true,
        welcome_seen: false,
        has_own_tasks: false,
    };
    assert!(should_show_welcome(fresh));
    assert!(marks_seen(welcome_decision(fresh)), "shown means seen");
    let seen_gate = WelcomeGate {
        welcome_seen: true,
        ..fresh
    };
    assert_eq!(
        welcome_decision(seen_gate),
        WelcomeDecision::None,
        "never again by itself"
    );
    assert_eq!(
        welcome_decision(WelcomeGate {
            has_own_tasks: true,
            ..fresh
        }),
        WelcomeDecision::SkipExperienced
    );
    assert_eq!(
        welcome_decision(WelcomeGate {
            prefs_ready: false,
            ..fresh
        }),
        WelcomeDecision::Wait
    );

    let mut t = mount();
    t.act(|t| {
        t.out.request(UiRequest::OpenDialog(OpenDialog::Welcome {
            role_answered: false,
        }))
    });
    assert!(t.dialogs.welcome.open);
    assert_eq!(
        t.dialogs.welcome.step,
        WelcomeStep::Role,
        "the role question comes first"
    );
    t.act(|t| t.dialogs.welcome.choose(None, &mut t.out));
    assert_eq!(
        t.take_intents(),
        [TasksIntent::Welcome(WelcomeIntent::ChooseRole(None))]
    );
    t.dialogs.welcome.learn();
    assert_eq!(t.dialogs.welcome.progress().as_deref(), Some("Step 1 of 3"));
    t.act(|t| t.dialogs.welcome.next(&mut t.out));
    t.act(|t| t.dialogs.welcome.next(&mut t.out));
    assert_eq!(t.dialogs.welcome.next_label(), "Done");
    t.act(|t| t.dialogs.welcome.next(&mut t.out));
    assert_eq!(
        t.take_intents().last(),
        Some(&TasksIntent::Welcome(WelcomeIntent::Close)),
        "Done closes it"
    );
    assert!(!t.dialogs.welcome.open);
}

#[test]
fn closing_the_role_question_skips_it() {
    let mut t = mount();
    t.act(|t| {
        t.out.request(UiRequest::OpenDialog(OpenDialog::Welcome {
            role_answered: false,
        }))
    });
    t.act(|t| t.dialogs.welcome.dismiss(&mut t.out));
    assert_eq!(
        t.take_intents(),
        [
            TasksIntent::Welcome(WelcomeIntent::ChooseRole(None)),
            TasksIntent::Welcome(WelcomeIntent::Close)
        ]
    );
    // Answered before: it opens at the basics, and a role answer goes out as chosen.
    t.act(|t| {
        t.out.request(UiRequest::OpenDialog(OpenDialog::Welcome {
            role_answered: true,
        }))
    });
    assert_eq!(t.dialogs.welcome.step, WelcomeStep::Basics);
    t.act(|t| {
        t.dialogs
            .welcome
            .choose(Some(TasksRole::Developer), &mut t.out)
    });
    assert_eq!(
        t.take_intents(),
        [TasksIntent::Welcome(WelcomeIntent::ChooseRole(Some(
            TasksRole::Developer
        )))]
    );
}

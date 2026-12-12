//! NT-50 contract: "Import tasks…" (`import-dialog.tsx`): pick a file (the app picks and parses
//! it off the UI thread; the dialog asks), the preview maps the file's people to members and says
//! what comes in, Import hands the chosen plan to the app's runner, a progress strip follows it,
//! and Done offers Undo of the whole import.

use std::collections::HashMap;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_tasks_core::importers::run::{ImportCounts, ImportDone};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::import::{parse_import, ImportStep};
use moduo_tasks_ui::intent::{ImportIntent, TasksIntent};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksUi, UiRequest};

const ASANA: &str = "Task ID,Name,Section/Column,Completed At,Assignee,Assignee Email,Projects\n\
1,Launch email,Planning,,Maya Chen,maya@example.com,Q4\n\
2,Venue,Planning,,Jan Novak,jan@acme.com,Q4\n";

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn ui() -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "me".into(),
            loaded: true,
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.set_people(HashMap::from([
        ("me".to_string(), "Sam Student".to_string()),
        ("maya".to_string(), "Maya Chen".to_string()),
        ("alex".to_string(), "Alex Kim".to_string()),
    ]));
    t.take_intents();
    t.act(|t| t.out.request(UiRequest::OpenImport));
    assert!(t.import.open);
    assert!(
        t.take_intents().contains(&TasksIntent::ReadImports),
        "your imports are read"
    );
    t
}

fn last(t: &mut TasksUi) -> Option<ImportIntent> {
    t.take_intents().into_iter().rev().find_map(|i| match i {
        TasksIntent::Import(i) => Some(i),
        _ => None,
    })
}

#[test]
fn pick_a_file_map_it_import_undo_the_import() {
    let mut t = ui();

    // 1. Pick: the dialog asks the app for a file; the app parses it and replies.
    t.act(|t| t.import.pick_file(&mut t.out));
    assert_eq!(last(&mut t), Some(ImportIntent::PickFile));
    let plan = parse_import("q4.csv", ASANA, "UTC");
    t.reply(Reply::ImportFile {
        name: "q4.csv".into(),
        plan,
    });

    // 2. The preview: what comes in, and who each person in the file is here.
    let f = t.import.preview.clone().expect("the preview");
    assert_eq!(f.line, "2 tasks, 1 project, 0 skipped");
    assert_eq!(f.people[0].words, "Jan Novak · jan@acme.com · 1 task");
    assert_eq!(f.people[0].value_label, "Unassigned");
    assert_eq!(f.people[1].value_label, "Maya Chen");
    let alex = t
        .import
        .assignee_choices(0)
        .find("alex")
        .unwrap()
        .pick
        .clone()
        .unwrap();
    t.act(|t| alex.run(t));
    assert_eq!(
        t.import.preview.as_ref().unwrap().people[0].value_label,
        "Alex Kim"
    );

    // 3. Import hands the chosen plan and the picks to the app's runner.
    assert_eq!(
        t.import.preview.as_ref().unwrap().run_label.as_deref(),
        Some("Import 2 tasks")
    );
    t.act(|t| t.import.run(&mut t.out));
    let Some(ImportIntent::Run { plan, people }) = last(&mut t) else {
        panic!("Import runs the plan")
    };
    assert_eq!(plan.projects[0].tasks.len(), 2);
    assert_eq!(
        people.assignee_of.get("jan@acme.com"),
        Some(&Some("alex".to_string()))
    );
    assert_eq!(
        people.assignee_of.get("maya@example.com"),
        Some(&Some("maya".to_string()))
    );

    // The progress strip follows the run.
    t.reply(Reply::ImportProgress { done: 1, total: 2 });
    assert_eq!(
        t.import.progress_line().as_deref(),
        Some("Imported 1 of 2 tasks…")
    );
    t.act(|t| t.import.stop(&mut t.out));
    assert_eq!(last(&mut t), Some(ImportIntent::Stop));

    // 4. Done: what the server made, and Undo of the whole import.
    let done = ImportDone {
        import_id: "run-1".into(),
        made: ImportCounts {
            tasks_created: 2,
            ..ImportCounts::default()
        },
        ..ImportDone::default()
    };
    t.reply(Reply::ImportFinished {
        outcome: Ok(done),
        names: vec!["Q4".into()],
    });
    let ImportStep::Done { lines, .. } = &t.import.step else {
        panic!("done")
    };
    assert_eq!(lines[0], "Imported 2 tasks into “Q4”.");
    t.act(|t| t.import.undo(&mut t.out));
    assert_eq!(
        last(&mut t),
        Some(ImportIntent::Undo {
            import_id: "run-1".into()
        })
    );
    assert_eq!(t.import.undo_label(), Some("Undoing…"));
    let said = "Moved 2 tasks to Recently deleted and 1 project".to_string();
    t.reply(Reply::ImportUndone(Some(said.clone())));
    let ImportStep::Done { undone, .. } = &t.import.step else {
        panic!("done")
    };
    assert_eq!(undone.as_ref(), Some(&said));
    assert_eq!(t.import.undo_label(), None, "Undo is offered once");
}

/// The toast's Undo ran first: the Done step shows it undone and offers no second Undo.
#[test]
fn the_done_step_shows_an_undo_made_from_the_toast() {
    let mut t = ui();
    let done = ImportDone {
        import_id: "run-1".into(),
        ..ImportDone::default()
    };
    t.reply(Reply::ImportFinished {
        outcome: Ok(done),
        names: vec![],
    });
    assert_eq!(t.import.undo_label(), Some("Undo this import"));
    let said = "Moved 2 tasks to Recently deleted".to_string();
    t.reply(Reply::ImportUndone(Some(said.clone())));
    let ImportStep::Done { undone, .. } = &t.import.step else {
        panic!("done")
    };
    assert_eq!(undone.as_ref(), Some(&said));
    assert_eq!(t.import.undo_label(), None);
    assert_eq!(last(&mut t), None, "nothing asked of the app");
}

#[test]
fn a_file_that_does_not_read_says_why_on_the_pick_step() {
    let mut t = ui();
    t.reply(Reply::ImportFile {
        name: "notes.txt".into(),
        plan: Err("This isn't an export we can read.".into()),
    });
    assert_eq!(
        t.import.step,
        ImportStep::Pick {
            error: Some("This isn't an export we can read.".into())
        }
    );
    assert!(t.import.preview.is_none());
}

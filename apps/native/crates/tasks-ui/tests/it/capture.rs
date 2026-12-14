//! NT-27 contract (AC11 its part), as amended 2026-12-07: c from the List and ⌘N from anywhere in
//! Tasks open Quick add, the web's capture dialog, for the place being looked at; Enter creates and
//! closes, ⌘Enter creates and stays; Esc closes. NT-28: the words' dates are the due date and show
//! as pills. Focus's c opens a capture filed into my queue. React: `capture/task-capture.tsx`.

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::capture::pills::{
    assign_menu, destination_menu, due_choices, more_menu, priority_menu, tags_menu,
};
use moduo_tasks_ui::capture::{queue_label, QuickAdd};
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::intent::TasksIntent;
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

fn ui() -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            tasks: Table::from((0..3).map(task).collect::<Vec<_>>()),
            buckets: Arc::new(vec![
                bucket("inbox", "Inbox", true),
                bucket("b1", "Acme rebrand", false),
            ]),
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.flush();
    t.take_intents();
    t
}

/// c in the List, ⌘N: the request the List sends.
fn open(t: &mut TasksUi, place: &str) {
    t.act(|t| {
        t.out.request(UiRequest::OpenCapture {
            place: place.into(),
            queue: false,
        })
    });
}

fn quick(t: &mut TasksUi) -> &mut QuickAdd {
    t.capture.quick.as_mut().expect("quick add is open")
}

fn type_title(t: &mut TasksUi, words: &str) {
    quick(t).title = TextEdit::new(words);
}

/// The creates flushed, as (title, place, due day).
fn creates(t: &mut TasksUi) -> Vec<(String, String, Option<String>)> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Edit(TaskEdit::CreateFull {
                title,
                place,
                change,
                ..
            }) => Some((title, place, change.due_on.flatten())),
            _ => None,
        })
        .collect()
}

fn s(t: &str) -> String {
    t.to_string()
}

#[test]
fn c_and_cmd_n_open_quick_add_for_the_place_and_enter_creates_there() {
    let mut t = ui();
    open(&mut t, "b1");
    assert!(t.capture.quick.is_some(), "c opens Quick add");
    assert_eq!(t.take_focus().as_deref(), Some("quick-add/title"));
    type_title(&mut t, "Call Ana");
    t.act(|t| t.capture.quick_create(&t.ctx, &mut t.out));
    assert!(t.capture.quick.is_none(), "Create closes it");
    let mut log = creates(&mut t);
    open(&mut t, "b1");
    type_title(&mut t, "Next up");
    t.act(|t| t.capture.quick_create_more(&t.ctx, &mut t.out));
    assert!(t.capture.quick.is_some(), "Create more keeps it open");
    assert!(quick(&mut t).title.text.is_empty(), "and empties it");
    type_title(&mut t, "And this");
    t.act(|t| t.capture.quick_create_more(&t.ctx, &mut t.out));
    t.act(|t| t.capture.close());
    assert!(t.capture.quick.is_none(), "Esc closes");
    log.extend(creates(&mut t));
    assert_eq!(
        log,
        vec![
            (s("Call Ana"), s("b1"), None),
            (s("Next up"), s("b1"), None),
            (s("And this"), s("b1"), None),
        ]
    );
}

#[test]
fn an_empty_title_creates_nothing() {
    let mut t = ui();
    open(&mut t, "b1");
    assert!(!quick(&mut t).can_create());
    t.act(|t| t.capture.quick_create(&t.ctx, &mut t.out));
    assert!(t.capture.quick.is_some(), "nothing to create: it stays");
    assert!(creates(&mut t).is_empty());
}

#[test]
fn a_date_in_the_words_becomes_the_due_date_and_its_pill_gives_the_words_back() {
    let mut t = ui();
    open(&mut t, "b1");
    type_title(&mut t, "Call Ana tomorrow");
    let ctx = t.ctx.clone();
    let pills = quick(&mut t).word_pills(&ctx);
    assert_eq!(
        pills.first().map(|p| p.0.as_str()),
        Some("tomorrow"),
        "the date shows as a pill"
    );
    t.act(|t| t.capture.quick_create_more(&t.ctx, &mut t.out));
    type_title(&mut t, "Call Ana tomorrow");
    let span = quick(&mut t).word_pills(&ctx)[0].1;
    t.act(|t| {
        t.capture
            .quick
            .as_mut()
            .unwrap()
            .remove_words(span, &mut t.out)
    });
    t.act(|t| t.capture.quick_create(&t.ctx, &mut t.out));
    assert_eq!(
        creates(&mut t),
        vec![
            (s("Call Ana"), s("b1"), Some(s("2026-10-10"))),
            (s("Call Ana"), s("b1"), None),
        ],
        "the words' date is the due date; removing its pill leaves the words"
    );
}

#[test]
fn a_place_that_is_no_project_captures_into_my_inbox() {
    let mut t = ui();
    open(&mut t, "all");
    let ctx = t.ctx.clone();
    assert_eq!(quick(&mut t).destination(&ctx), (s("Inbox"), true));
    assert_eq!(quick(&mut t).assign_value(&ctx).as_deref(), Some("You"));
}

#[test]
fn the_pills_edit_the_draft_and_the_create_carries_them() {
    let mut t = ui();
    open(&mut t, "all");
    let ctx = t.ctx.clone();
    let q = quick(&mut t).clone();
    // Destination, priority, due, estimate: each a pick on the draft, never a write.
    for (menu, id) in [
        (destination_menu(&q, &ctx), "project-b1"),
        (priority_menu(&q), "priority-high"),
        (due_choices(&q, &ctx), "due-tomorrow"),
        (more_menu(&q, &ctx), "estimate-30"),
        (assign_menu(&q, &ctx), "assignee-none"),
    ] {
        let pick = menu.find(id).and_then(|c| c.pick.clone()).expect(id);
        assert!(pick.intent().is_none(), "{id} edits the draft");
        t.act(|t| pick.run(t));
    }
    assert!(t.take_intents().is_empty(), "nothing written yet");
    let tags = tags_menu(quick(&mut t), &ctx);
    assert_eq!(tags.labels(), ["Type # in the title to make a tag."]);
    let d = quick(&mut t).draft.clone();
    assert_eq!(d.bucket_id, "b1");
    assert_eq!(d.priority, Some(PriorityLevel::High));
    assert_eq!(d.due_on.as_deref(), Some("2026-10-10"));
    assert!(d.assignee_id.is_none());
    type_title(&mut t, "Ship it");
    t.act(|t| {
        let q = t.capture.quick.as_mut().unwrap();
        q.description = TextEdit::new("the notes");
        q.add_subtask(&mut t.out);
        q.subtasks[0] = TextEdit::new("first");
        q.enter_subtask(0, &mut t.out);
    });
    assert_eq!(
        t.take_focus().as_deref(),
        Some("quick-add/subtask/1"),
        "⏎ starts the next"
    );
    t.act(|t| t.capture.quick_create(&t.ctx, &mut t.out));
    match t.take_intents().pop() {
        Some(TasksIntent::Edit(TaskEdit::CreateFull {
            title,
            place,
            change,
            subtasks,
            ..
        })) => {
            assert_eq!((title.as_str(), place.as_str()), ("Ship it", "b1"));
            assert_eq!(change.description.as_deref(), Some("the notes"));
            assert_eq!(change.priority, Some(Some(PriorityLevel::High)));
            assert_eq!(change.estimate_minutes, Some(Some(30)));
            assert_eq!(change.assignee_id, Some(None));
            assert_eq!(subtasks, ["first"], "an empty subtask is dropped");
        }
        other => panic!("expected a create, got {other:?}"),
    }
}

#[test]
fn focus_s_capture_files_into_my_queue_and_stays_for_the_next() {
    let mut t = ui();
    t.act(|t| {
        t.out.request(UiRequest::OpenCapture {
            place: "today".into(),
            queue: true,
        })
    });
    assert_eq!(
        queue_label(t.capture.dialog.as_ref().unwrap().queue),
        "Add to Focus · on"
    );
    t.act(|t| {
        t.capture.dialog.as_mut().unwrap().field = TextEdit::new("Call Ana tomorrow");
        t.capture.dialog_commit(&t.ctx, &mut t.out);
    });
    assert!(
        t.capture.dialog.as_ref().unwrap().field.text.is_empty(),
        "kept for the next one"
    );
    t.act(|t| {
        t.capture.dialog_toggle_queue();
        t.capture.dialog.as_mut().unwrap().field = TextEdit::new("Plain");
        t.capture.dialog_commit(&t.ctx, &mut t.out);
    });
    let out: Vec<_> = t
        .take_intents()
        .into_iter()
        .filter(|i| matches!(i, TasksIntent::Edit(_)))
        .collect();
    assert_eq!(
        out,
        [
            TasksIntent::Edit(TaskEdit::CreateParsed {
                title: "Call Ana".into(),
                place: "today".into(),
                queue: true,
                due_day: Some("2026-10-10".into()),
                scheduled_at: None,
                recurrence: None,
            }),
            TasksIntent::Edit(TaskEdit::Create {
                title: "Plain".into(),
                place: "today".into(),
                queue: false,
            }),
        ]
    );
}

#[test]
fn nothing_opens_without_rights() {
    let mut t = ui();
    t.set_can_edit(false);
    open(&mut t, "b1");
    assert!(!t.capture.is_open());
}

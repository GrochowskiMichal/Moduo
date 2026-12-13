//! NT-40 contract (AC15 its part, AC8's keys, NV-15's facts): the Focus place. The Now card is the
//! first open task of my queue, Done takes the next, Skip moves it to the end, and with nothing
//! lined up it says so; the keys (⏎ Done, Esc declines an offer, C captures, S skips, W hands off,
//! ⇧F makes an Up next row the Now card); the Now card's quiet line, subtasks and Up next's rows;
//! the hand-off form. React: `focus-view.tsx`, `focus-now-card.tsx`, `focus-up-next.tsx`,
//! `focus-empty-state.tsx`, `focus-hand-off.tsx`.
//!
//! The trap: Focus may keep nothing selected; it draws the queue it is handed (a queue op's answer
//! replaces the whole slice), never a copy of its own.

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task, TaskQueueEntry};
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::statuses::StatusTarget;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::focus::card::{description_extent, meta_line, subtask_progress, subtasks_of};
use moduo_tasks_ui::focus::up_next::{up_next_label, up_next_rows, UpNextRow};
use moduo_tasks_ui::focus::{options_menu, NOTHING_LINED_UP};
use moduo_tasks_ui::intent::{FocusIntent, HandOff, TasksIntent};
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{TasksUi, UiRequest};

fn bucket(id: &str, name: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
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

fn task(id: &str) -> Task {
    task_in(id, "b1")
}

fn task_in(id: &str, bucket: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: bucket.into(),
        title: format!("Task {id}"),
        position: id.into(),
        assignee_id: Some("u1".into()),
        status_category: Some(TaskStatusCategory::Todo),
        ..Task::default()
    }
}

fn entry(task_id: &str, position: &str) -> TaskQueueEntry {
    TaskQueueEntry {
        id: format!("q-{task_id}"),
        workspace_id: "w".into(),
        user_id: "u1".into(),
        task_id: task_id.into(),
        position: position.into(),
        queued_at: String::new(),
        updated_at: String::new(),
    }
}

fn snap(tasks: Vec<Task>, queue: Vec<TaskQueueEntry>) -> Arc<Snapshot> {
    Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            tasks: Table::from(tasks),
            buckets: Arc::new(vec![bucket("b1", "Website"), bucket("b2", "Mobile app")]),
            queue: Arc::new(queue),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

fn three() -> Arc<Snapshot> {
    snap(
        vec![task("t0"), task("t1"), task("t2")],
        vec![entry("t0", "a"), entry("t1", "b"), entry("t2", "c")],
    )
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 14)
            .at(10, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn mount(s: Arc<Snapshot>) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(s);
    t.pick("today");
    t.flush();
    t.take_intents();
    t
}

/// The Focus intents flushed since the last call.
fn seen(t: &mut TasksUi) -> Vec<FocusIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Focus(f) => Some(f),
            _ => None,
        })
        .collect()
}

fn now_title(t: &TasksUi) -> Option<String> {
    t.focus.now().map(|n| n.title.clone())
}

#[test]
fn done_takes_the_next_from_the_queue() {
    let mut t = mount(three());
    assert_eq!(now_title(&t).as_deref(), Some("Task t0"));
    t.key(TaskKey::FocusEnter);
    assert_eq!(seen(&mut t), [FocusIntent::Done { id: "t0".into() }]);
    // The owner checks it off: the next one is Now.
    let mut done = task("t0");
    done.status = TaskStatus::Done;
    done.status_category = Some(TaskStatusCategory::Done);
    t.set_snapshot(snap(
        vec![done, task("t1"), task("t2")],
        vec![entry("t0", "a"), entry("t1", "b"), entry("t2", "c")],
    ));
    assert_eq!(now_title(&t).as_deref(), Some("Task t1"));
}

#[test]
fn skip_moves_to_the_end() {
    let mut t = mount(three());
    t.key(TaskKey::FocusSkip);
    assert_eq!(seen(&mut t), [FocusIntent::Skip { id: "t0".into() }]);
    t.set_snapshot(snap(
        vec![task("t0"), task("t1"), task("t2")],
        vec![entry("t1", "b"), entry("t2", "c"), entry("t0", "d")],
    ));
    assert_eq!(now_title(&t).as_deref(), Some("Task t1"));
    let label = up_next_label(t.focus.up_next());
    assert!(label.starts_with("Up next · 2"), "{label}");
    assert_eq!(
        t.focus.up_next().last().map(|t| t.id.as_str()),
        Some("t0"),
        "t0 waits at the end of Up next"
    );
}

#[test]
fn the_empty_states() {
    let t = mount(snap(vec![task("t0")], vec![]));
    assert!(t.focus.now().is_none());
    assert_eq!(NOTHING_LINED_UP, "Nothing lined up");
    assert!(t.focus.today.is_empty(), "nothing scheduled today");

    // What's scheduled today is offered to line up.
    let mut today = task("t1");
    today.scheduled_at = Some("2026-10-14T15:00:00Z".into());
    let mut t = mount(snap(vec![task("t0"), today], vec![]));
    assert_eq!(
        t.focus
            .today
            .iter()
            .map(|t| t.id.as_str())
            .collect::<Vec<_>>(),
        ["t1"]
    );
    t.act(|t| t.focus.line_up("t1", &t.ctx, &mut t.out));
    assert_eq!(
        seen(&mut t),
        [FocusIntent::LineUp {
            ids: vec!["t1".into()]
        }]
    );
}

// ── the keys (old `keys_focus.rs`) ──

#[test]
fn enter_finishes_the_now_card() {
    let mut t = mount(three());
    assert!(t.key(TaskKey::FocusEnter));
    assert_eq!(seen(&mut t), [FocusIntent::Done { id: "t0".into() }]);
}

#[test]
fn escape_with_no_offer_does_nothing() {
    let mut t = mount(three());
    assert!(
        !t.key(TaskKey::FocusDecline),
        "Esc bubbles to the wider scope"
    );
    assert!(seen(&mut t).is_empty());
}

#[test]
fn c_captures() {
    let mut t = mount(three());
    t.key(TaskKey::FocusCapture);
    let d = t.capture.dialog.as_ref().expect("Focus's capture opens");
    assert_eq!(
        (d.place.as_str(), d.queue),
        ("today", true),
        "into my queue"
    );
    assert_eq!(t.take_focus().as_deref(), Some("capture/field"));
}

#[test]
fn s_skips() {
    let mut t = mount(three());
    t.key(TaskKey::FocusSkip);
    assert_eq!(seen(&mut t), [FocusIntent::Skip { id: "t0".into() }]);
}

#[test]
fn w_hands_off() {
    let mut t = mount(three());
    t.key(TaskKey::FocusHandOff);
    let f = t.focus.hand_off.as_ref().expect("the hand-off opens");
    assert_eq!(f.task_id, "t0");
    assert_eq!(t.take_focus().as_deref(), Some("hand-off/query"));
}

#[test]
fn shift_f_makes_an_up_next_row_the_now_card() {
    let mut t = mount(three());
    t.act(|t| t.focus.select("t2", &mut t.out));
    assert_eq!(
        t.take_focus().as_deref(),
        Some("focus/screen"),
        "the screen takes the keys"
    );
    t.key(TaskKey::FocusPromote);
    assert_eq!(seen(&mut t), [FocusIntent::Promote { id: "t2".into() }]);
}

#[test]
fn nothing_writes_without_rights() {
    let mut t = mount(three());
    t.set_can_edit(false);
    for k in [
        TaskKey::FocusEnter,
        TaskKey::FocusSkip,
        TaskKey::FocusHandOff,
        TaskKey::FocusCapture,
    ] {
        t.key(k);
    }
    assert!(seen(&mut t).is_empty());
    assert!(t.focus.hand_off.is_none() && !t.capture.is_open());
}

#[test]
fn alt_shift_arrows_move_the_selected_row() {
    let mut t = mount(three());
    t.act(|t| t.focus.select("t2", &mut t.out));
    let mut moved = false;
    t.act(|t| moved = t.focus.move_selected(true, &t.ctx, &mut t.out));
    assert!(moved);
    assert_eq!(
        seen(&mut t),
        [FocusIntent::Reorder {
            id: "t2".into(),
            after: Some("t0".into())
        }],
        "up: right after Now"
    );
    t.act(|t| moved = t.focus.move_selected(false, &t.ctx, &mut t.out));
    assert!(!moved, "the last row goes no lower");
}

// ── the Now card and Up next (old `focus_parity.rs`, its facts) ──

fn parity() -> Arc<Snapshot> {
    let now = Task {
        title: "Redesign the pricing page".into(),
        due_date: Some("2026-10-12T00:00:00.000Z".into()),
        priority: Some(PriorityLevel::High),
        description: (1..=14)
            .map(|i| format!("Line {i} of a long description"))
            .collect::<Vec<_>>()
            .join("\n"),
        ..task("t0")
    };
    let sub = |id: &str, done: bool| Task {
        parent_id: Some("t0".into()),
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
        ..task(id)
    };
    let mut attachments = std::collections::HashMap::new();
    attachments.insert("t0".to_string(), 2);
    let mut s = (*snap(
        vec![
            now,
            sub("s1", true),
            sub("s2", false),
            sub("s3", false),
            task("t1"),
            task_in("t2", "b2"),
        ],
        vec![entry("t0", "a"), entry("t1", "b"), entry("t2", "c")],
    ))
    .clone();
    s.attachment_counts = Arc::new(attachments);
    Arc::new(s)
}

fn parity_clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(13, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

#[test]
fn the_header_is_the_title_and_its_options() {
    assert_eq!(options_menu().labels(), ["Arrange by project"]);
    assert!(
        options_menu().find("focus-arrange").unwrap().disabled,
        "not on this app yet"
    );
}

#[test]
fn the_now_card_says_its_quiet_line() {
    let s = parity();
    let now = s.tasks[0].clone();
    assert_eq!(
        meta_line(&now, &s, &parity_clock()).words(),
        "Website · Due Mon · 2 files · High priority"
    );
}

#[test]
fn the_description_folds_with_show_more() {
    let s = parity();
    let (lines, blocks) = description_extent(&s.tasks[0].description);
    assert_eq!(
        (lines, blocks),
        (14, 14),
        "fourteen short lines: past max-h-36"
    );
    let mut t = mount(parity());
    t.act(|t| t.focus.toggle_expanded("t0"));
    assert_eq!(t.focus.expanded.as_deref(), Some("t0"));
    t.act(|t| t.focus.toggle_expanded("t0"));
    assert!(t.focus.expanded.is_none());
}

#[test]
fn subtasks_read_done_of_all_and_check_off() {
    let s = parity();
    let subs = subtasks_of(&s, "t0");
    assert_eq!(
        subs.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        ["s1", "s2", "s3"]
    );
    assert_eq!(
        format!("Subtasks {}", subtask_progress(&subs)),
        "Subtasks 1/3"
    );
    let mut t = mount(parity());
    t.act(|t| t.focus.check("s2", &t.ctx, &mut t.out));
    t.act(|t| t.focus.check("s1", &t.ctx, &mut t.out));
    let edits: Vec<_> = t
        .take_intents()
        .into_iter()
        .filter(|i| matches!(i, TasksIntent::Edit(_)))
        .collect();
    assert_eq!(
        edits,
        [
            TasksIntent::Edit(TaskEdit::Status {
                id: "s2".into(),
                target: StatusTarget::Category(TaskStatusCategory::Done)
            }),
            TasksIntent::Edit(TaskEdit::Status {
                id: "s1".into(),
                target: StatusTarget::Category(TaskStatusCategory::Todo)
            }),
        ]
    );
}

#[test]
fn up_next_is_numbered_rows_with_a_line_where_the_project_changes() {
    let t = mount(parity());
    assert_eq!(up_next_label(t.focus.up_next()), "Up next · 2");
    let rows = up_next_rows(t.focus.up_next(), &t.ctx.snapshot);
    let said: Vec<String> = rows
        .iter()
        .map(|r| match r {
            UpNextRow::Divider { key, name, .. } => format!("{key}={name}"),
            UpNextRow::Task { id, number, .. } => format!("{id}#{number}"),
        })
        .collect();
    assert_eq!(
        said,
        [
            "focus-divider-b1=Website",
            "t1#1",
            "focus-divider-b2=Mobile app",
            "t2#2"
        ]
    );
    // The row's actions: ▶ Focus on this, ✕ Remove from Focus.
    let mut t = t;
    t.act(|t| t.focus.promote("t1", &t.ctx, &mut t.out));
    t.act(|t| t.focus.remove("t2", &t.ctx, &mut t.out));
    assert_eq!(
        seen(&mut t),
        [
            FocusIntent::Promote { id: "t1".into() },
            FocusIntent::Remove { id: "t2".into() }
        ]
    );
}

// ── the hand-off (old `focus_hand_off.rs`, app `tasks_focus.rs`) ──

#[test]
fn a_hand_off_picks_a_target_then_writes_it_with_the_note() {
    let mut t = mount(three());
    t.key(TaskKey::FocusHandOff);
    t.take_focus();
    // ⏎ with nothing typed: still picking.
    t.act(|t| t.focus.hand_off_commit_query(&mut t.out));
    assert!(t.focus.hand_off.as_ref().unwrap().target.is_none());
    t.act(|t| {
        t.focus.hand_off.as_mut().unwrap().query = moduo_ui::rune::TextEdit::new("  Ana  ");
        t.focus.hand_off_commit_query(&mut t.out);
    });
    let f = t.focus.hand_off.as_ref().unwrap();
    assert_eq!(f.target_label().as_deref(), Some("Waiting on Ana"));
    assert_eq!(
        t.take_focus().as_deref(),
        Some("hand-off/note"),
        "the note takes the keys"
    );
    t.act(|t| {
        t.focus.hand_off_check_back("tomorrow");
        t.focus.hand_off.as_mut().unwrap().note = moduo_ui::rune::TextEdit::new("drafted the copy");
        t.focus.hand_off_submit(&t.ctx, &mut t.out);
    });
    assert!(t.focus.hand_off.is_none(), "it closes");
    let out = t.take_intents();
    assert_eq!(
        out,
        [
            TasksIntent::HandOff(HandOff {
                task_id: "t0".into(),
                target: "Ana".into(),
                check_back_at: Some("2026-10-15T09:00:00Z".into()),
                note: "drafted the copy".into(),
            }),
            TasksIntent::Edit(TaskEdit::PostComment {
                id: "t0".into(),
                body: "Where I left off: drafted the copy".into(),
            }),
        ]
    );
}

#[test]
fn cancel_and_change_go_back() {
    let mut t = mount(three());
    t.key(TaskKey::FocusHandOff);
    t.act(|t| t.focus.hand_off_choose("Design review", &mut t.out));
    t.act(|t| t.focus.hand_off_change(&mut t.out));
    assert!(t.focus.hand_off.as_ref().unwrap().target.is_none());
    t.act(|t| t.focus.hand_off_submit(&t.ctx, &mut t.out));
    assert!(t.focus.hand_off.is_some(), "no target: nothing to hand off");
    t.act(|t| t.focus.hand_off_cancel());
    assert!(t.focus.hand_off.is_none());
    assert!(!t
        .take_intents()
        .iter()
        .any(|i| matches!(i, TasksIntent::HandOff(_))));
}

#[test]
fn the_offer_between_two_tasks_is_taken_or_declined() {
    // t0 in b1 hands off, t1 next is in b2: a quick task from b1 is offered.
    let mut quick = task("q1");
    quick.estimate_minutes = Some(Some(10));
    let s = snap(
        vec![task("t0"), task_in("t1", "b2"), quick],
        vec![entry("t0", "a"), entry("t1", "b")],
    );
    let mut t = mount(s);
    t.act(|t| t.focus.handed_off("t0", &t.ctx));
    assert_eq!(t.focus.between.as_ref().map(|t| t.id.as_str()), Some("q1"));
    // While it waits, ⏎ takes it rather than finishing Now.
    t.key(TaskKey::FocusEnter);
    assert_eq!(seen(&mut t), [FocusIntent::Promote { id: "q1".into() }]);
    assert!(t.focus.between.is_none());
    t.act(|t| t.focus.handed_off("t0", &t.ctx));
    assert!(t.key(TaskKey::FocusDecline), "Esc declines it");
    assert!(t.focus.between.is_none() && seen(&mut t).is_empty());
}

#[test]
fn the_capture_request_is_focus_s() {
    let mut t = mount(three());
    t.act(|t| t.focus.capture(&t.ctx, &mut t.out));
    assert!(t.capture.dialog.is_some());
    // The same request from elsewhere opens quick add instead.
    t.act(|t| {
        t.out.request(UiRequest::OpenCapture {
            place: "b1".into(),
            queue: false,
        })
    });
    assert!(t.capture.quick.is_some() && t.capture.dialog.is_none());
}

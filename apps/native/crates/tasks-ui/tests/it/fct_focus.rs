//! The Focus screen drawn headless (old `focus_parity.rs`, the drawing half of `focus.rs` and
//! `keys_focus.rs`): the `max-w-2xl` column, the header, the Now card's quiet line, its folded
//! description, subtasks and buttons, Up next's numbered rows and project lines, selecting a row
//! and ⌥⇧↑/↓, the hand-off form taking the keyboard, Focus's capture opening on C, and the empty
//! state.

use crate::fct_support;

use std::collections::HashMap;

use fct_support::*;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_ui::capture::capture_view;
use moduo_tasks_ui::focus::focus_view;
use moduo_tasks_ui::intent::FocusIntent;
use moduo_tasks_ui::{TasksIntent, TasksUi};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::{Cx, El, Key, Mods, Runtime};
use moduo_ui::{sp, theme, Token};

fn view(h: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = focus_view::<Host>(&h.t, &mut ov);
    capture_view::<Host>(&h.t, &mut ov);
    root(body, ov)
}

fn sub(id: &str, done: bool) -> Task {
    let mut t = Task {
        parent_id: Some("t0".into()),
        ..task(id, "b1")
    };
    if done {
        t.status = TaskStatus::Done;
        t.status_category = Some(TaskStatusCategory::Done);
    }
    t
}

/// The old parity fixture: a Now card due Mon, high priority, two files, a 14-line description
/// and three subtasks (one done); Up next t1 (Website) and t2 (Mobile app).
fn tasks() -> TasksUi {
    let now = Task {
        title: "Redesign the pricing page".into(),
        due_date: Some("2026-10-12T00:00:00.000Z".into()),
        priority: Some(PriorityLevel::High),
        description: (1..=14)
            .map(|i| format!("Line {i} of a long description"))
            .collect::<Vec<_>>()
            .join("\n"),
        ..task("t0", "b1")
    };
    let mut files = HashMap::new();
    files.insert("t0".to_string(), 2);
    tasks_on(
        snapshot(
            vec![
                now,
                sub("s1", true),
                sub("s2", false),
                sub("s3", false),
                task("t1", "b1"),
                task("t2", "b2"),
            ],
            vec![entry("t0", "a"), entry("t1", "b"), entry("t2", "c")],
            files,
        ),
        "today",
    )
}

fn drawn() -> Runtime<Host> {
    mount(tasks(), view)
}

fn focus_intents(rt: &mut Runtime<Host>) -> Vec<FocusIntent> {
    ran(rt)
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Focus(f) => Some(f),
            _ => None,
        })
        .collect()
}

#[test]
fn the_header_is_the_title_and_its_options() {
    let rt = drawn();
    assert_eq!(label(&rt, "focus-title").as_deref(), Some("Focus"));
    assert!(live(&rt, "focus-options").is_some(), "the header's ⋯");
    let title = rect(&rt, "focus-title");
    let card = rect(&rt, "focus-now");
    assert!(
        title[1] + title[3] <= card[1],
        "the title sits over the card"
    );
}

#[test]
fn the_column_is_max_2xl_and_centred() {
    let rt = drawn();
    let card = rect(&rt, "focus-now");
    // max-w-2xl: 42rem, centred in the 900 px window.
    assert!(close(card[2], sp(168.)), "width {}", card[2]);
    assert!(
        close(card[0], (WINDOW.0 - sp(168.)) / 2.0),
        "left {}",
        card[0]
    );
    let up = rect(&rt, "focus-up-next");
    assert!(close(up[0], card[0]), "Up next shares the column");
}

#[test]
fn the_now_card_has_its_quiet_line_and_start() {
    let rt = drawn();
    assert_eq!(
        label(&rt, "focus-now").as_deref(),
        Some("Redesign the pricing page")
    );
    assert_eq!(
        label(&rt, "focus-now-meta").as_deref(),
        Some("Website · Due Mon · 2 files · High priority")
    );
    let sm = theme::px(Token::CtrlHSm);
    assert!(close(rect(&rt, "focus-now-meta")[3], sm));
    assert!(close(rect(&rt, "focus-start")[3], sm));
    assert_eq!(
        label(&rt, "focus-start").as_deref(),
        Some("Start · Per task")
    );
}

#[test]
fn the_description_folds_at_nine_rem_and_unfolds_with_show_more() {
    let mut rt = drawn();
    assert!(close(rect(&rt, "focus-description")[3], sp(36.)));
    assert_eq!(
        label(&rt, "focus-description-more").as_deref(),
        Some("Show more")
    );
    click(&mut rt, "focus-description-more");
    assert_eq!(
        label(&rt, "focus-description-more").as_deref(),
        Some("Show less")
    );
    assert!(
        rect(&rt, "focus-description")[3] > sp(36.) + 1.0,
        "unfolded"
    );
}

#[test]
fn subtasks_read_done_of_all_over_row_high_rows_and_check_off() {
    let mut rt = drawn();
    assert_eq!(
        label(&rt, "focus-subtasks").as_deref(),
        Some("Subtasks 1/3")
    );
    let row = theme::px(Token::RowH);
    for id in ["s1", "s2", "s3"] {
        assert!(
            close(rect(&rt, &format!("focus-subtask-{id}"))[3], row),
            "{id}"
        );
    }
    click(&mut rt, "focus-subtask-s2-check");
    assert!(
        ran(&mut rt)
            .iter()
            .any(|i| matches!(i, TasksIntent::Edit(e) if format!("{e:?}").contains("s2"))),
        "the check is a status edit"
    );
}

#[test]
fn done_skip_and_hand_off_are_small_buttons_with_their_keys() {
    let mut rt = drawn();
    let sm = theme::px(Token::CtrlHSm);
    for id in ["focus-done", "focus-skip", "focus-hand-off-btn"] {
        assert!(close(rect(&rt, id)[3], sm), "{id}");
    }
    for id in ["focus-done-key", "focus-skip-key", "focus-hand-off-key"] {
        assert!(live(&rt, id).is_some(), "{id}");
    }
    click(&mut rt, "focus-done");
    assert_eq!(
        focus_intents(&mut rt),
        [FocusIntent::Done { id: "t0".into() }]
    );
}

#[test]
fn up_next_is_numbered_rows_with_a_line_where_the_project_changes() {
    let rt = drawn();
    assert!(label(&rt, "focus-up-next")
        .unwrap_or_default()
        .starts_with("Up next · 2"));
    let row = theme::px(Token::RowH);
    assert!(close(rect(&rt, "focus-next-t1")[3], row));
    assert_eq!(label(&rt, "focus-next-t1-number").as_deref(), Some("1"));
    assert_eq!(label(&rt, "focus-next-t2-number").as_deref(), Some("2"));
    assert_eq!(label(&rt, "focus-divider-b1").as_deref(), Some("Website"));
    assert_eq!(
        label(&rt, "focus-divider-b2").as_deref(),
        Some("Mobile app")
    );
    // The row's actions are React's two icons, shown on hover.
    let promote = el(&rt, "focus-next-t1-promote");
    assert!(promote.opacity < 0.01, "hidden at rest");
    assert!(live(&rt, "focus-next-t1-remove").is_some());
}

#[test]
fn a_row_is_selected_by_a_press_and_moves_with_option_shift_arrows() {
    let mut rt = drawn();
    click(&mut rt, "focus-next-t1");
    assert_eq!(rt.state.t.focus.selected.as_deref(), Some("t1"));
    assert_eq!(focused(&rt).as_deref(), Some("focus/screen"));
    ran(&mut rt);
    let mods = Mods {
        alt: true,
        shift: true,
        ..Mods::default()
    };
    press(&mut rt, Key::Down, mods);
    assert_eq!(
        focus_intents(&mut rt),
        [FocusIntent::Reorder {
            id: "t1".into(),
            after: Some("t2".into())
        }]
    );
    press(&mut rt, Key::Up, mods);
    assert!(
        focus_intents(&mut rt).is_empty(),
        "the first row can't go up"
    );
    click(&mut rt, "focus-next-t1-promote");
    assert_eq!(
        focus_intents(&mut rt),
        [FocusIntent::Promote { id: "t1".into() }]
    );
}

#[test]
fn hand_off_opens_with_the_keyboard_in_its_query() {
    let mut rt = drawn();
    click(&mut rt, "focus-hand-off-btn");
    assert!(live(&rt, "focus-hand-off").is_some(), "the dialog");
    assert_eq!(focused(&rt).as_deref(), Some("hand-off/query"));
    act(&mut rt, |h| {
        h.t.focus.hand_off.as_mut().unwrap().query = moduo_ui::rune::TextEdit::new("Ana");
    });
    assert_eq!(label(&rt, "hand-off-typed").as_deref(), Some("Ana"));
    click(&mut rt, "hand-off-typed");
    assert_eq!(
        label(&rt, "hand-off-target").as_deref(),
        Some("Waiting on Ana")
    );
    assert_eq!(focused(&rt).as_deref(), Some("hand-off/note"));
    assert!(live(&rt, "hand-off-check-back-none").is_some());
}

#[test]
fn c_opens_focus_capture_with_the_keyboard_in_its_field() {
    let mut rt = drawn();
    click(&mut rt, "focus-title");
    press(&mut rt, letter("c"), Mods::default());
    assert!(live(&rt, "focus-capture").is_some(), "the dialog");
    assert_eq!(focused(&rt).as_deref(), Some("capture/field"));
    assert_eq!(
        label(&rt, "capture-queue").as_deref(),
        Some("Add to Focus · on")
    );
}

#[test]
fn with_nothing_lined_up_it_says_so_and_offers_today() {
    let mut today = task("t1", "b1");
    today.scheduled_at = Some("2026-10-09T15:00:00Z".into());
    let t = tasks_on(
        snapshot(vec![task("t0", "b1"), today], vec![], HashMap::new()),
        "today",
    );
    let mut rt = mount(t, view);
    assert_eq!(
        label(&rt, "focus-empty").as_deref(),
        Some("Nothing lined up")
    );
    click(&mut rt, "focus-add-t1");
    assert_eq!(
        focus_intents(&mut rt),
        [FocusIntent::LineUp {
            ids: vec!["t1".into()]
        }]
    );
}

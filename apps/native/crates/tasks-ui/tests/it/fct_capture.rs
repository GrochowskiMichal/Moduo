//! Quick add drawn headless (old `capture.rs` tests' drawing half, `quick_add.rs`): it opens over
//! the window with the keyboard in its title, the header names where it goes, the pills read
//! their values, a recognised date shows as a pill whose × gives the words back, a pill's menu
//! edits the draft, and Create goes out.

use crate::fct_support;

use std::collections::HashMap;

use fct_support::*;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_ui::capture::capture_view;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::{on_tx, TasksIntent, TasksUi, UiRequest};
use moduo_ui::primitives::{root, Button, Overlays};
use moduo_ui::rune::{self, Cx, El, Key, Mods, Runtime, TextEdit};

/// A bare window with a "New" button that asks for quick add in Website, and the capture layer.
fn view(h: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = rune::col().child(
        Button::new("New")
            .key("test-new")
            .on_press_tx(on_tx::<Host>(|t| {
                t.out.request(UiRequest::OpenCapture {
                    place: "b1".into(),
                    queue: false,
                })
            }))
            .build(),
    );
    capture_view::<Host>(&h.t, &mut ov);
    root(body, ov)
}

fn tasks() -> TasksUi {
    tasks_on(
        snapshot(vec![task("t0", "b1")], vec![], HashMap::new()),
        "b1",
    )
}

fn opened() -> Runtime<Host> {
    let mut rt = mount(tasks(), view);
    click(&mut rt, "test-new");
    rt
}

fn title(rt: &mut Runtime<Host>, words: &str) {
    let words = words.to_string();
    act(rt, |h| {
        h.t.capture.quick.as_mut().unwrap().title = TextEdit::new(words)
    });
}

#[test]
fn quick_add_opens_with_the_keyboard_in_its_title() {
    let rt = opened();
    assert!(live(&rt, "quick-add").is_some(), "the dialog");
    assert!(live(&rt, "quick-add-body").is_some());
    assert_eq!(focused(&rt).as_deref(), Some("quick-add/title"));
}

#[test]
fn the_header_says_where_it_goes() {
    let rt = opened();
    assert_eq!(
        label(&rt, "quick-add-type-trigger").as_deref(),
        Some("Capture type: Task")
    );
    assert_eq!(
        label(&rt, "quick-add-destination-trigger").as_deref(),
        Some("Destination: Website")
    );
}

#[test]
fn the_pills_read_their_values() {
    let rt = opened();
    for (key, want) in [
        ("quick-add-assign", "Assign: You"),
        ("quick-add-due", "Due"),
        ("quick-add-tags", "Tags"),
        ("quick-add-priority", "Priority"),
        ("quick-add-more", "More"),
    ] {
        assert_eq!(label(&rt, key).as_deref(), Some(want), "{key}");
    }
}

#[test]
fn a_pill_menu_edits_the_draft() {
    let mut rt = opened();
    click(&mut rt, "quick-add-priority");
    assert!(live(&rt, "priority-high").is_some(), "the menu opens");
    click(&mut rt, "priority-high");
    assert_eq!(
        rt.state.t.capture.quick.as_ref().unwrap().draft.priority,
        Some(PriorityLevel::High)
    );
    assert_eq!(
        label(&rt, "quick-add-priority").as_deref(),
        Some("Priority: High")
    );
    assert!(ran(&mut rt).is_empty(), "nothing is written before Create");
}

#[test]
fn a_date_in_the_words_shows_as_a_pill_whose_x_gives_them_back() {
    let mut rt = opened();
    title(&mut rt, "Call Ana tomorrow");
    assert_eq!(label(&rt, "capture-pill-0").as_deref(), Some("tomorrow"));
    click(&mut rt, "capture-pill-0-remove");
    let left = rt
        .state
        .t
        .capture
        .quick
        .as_ref()
        .unwrap()
        .title
        .text
        .clone();
    assert_eq!(left.trim(), "Call Ana");
    assert!(live(&rt, "capture-pill-0").is_none());
}

#[test]
fn create_is_off_without_a_title_and_sends_the_task_with_one() {
    let mut rt = opened();
    assert!(
        el(&rt, "quick-add-create").opacity < 1.0,
        "off without a title"
    );
    title(&mut rt, "Write the brief");
    click(&mut rt, "quick-add-create");
    let made: Vec<_> = ran(&mut rt)
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Edit(TaskEdit::CreateFull { title, place, .. }) => Some((title, place)),
            _ => None,
        })
        .collect();
    assert_eq!(made, [("Write the brief".to_string(), "b1".to_string())]);
    assert!(rt.state.t.capture.quick.is_none(), "Create closes it");
}

#[test]
fn add_subtasks_puts_the_keyboard_in_the_new_field() {
    let mut rt = opened();
    click(&mut rt, "quick-add-subtasks");
    assert_eq!(focused(&rt).as_deref(), Some("quick-add/subtask/0"));
    press(&mut rt, Key::Escape, Mods::default());
    assert!(rt.state.t.capture.quick.is_none(), "Esc closes");
}

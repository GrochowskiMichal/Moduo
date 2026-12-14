//! NV-15 contract (AC12): Upcoming as React draws it (`upcoming-view.tsx` grouping, `upcoming.ts`
//! `upcomingHeaderLine` / `upcomingWhen`, `task-list-parts.tsx` `ListGroupHeader`). A day's header is
//! its name and a quiet "· Fri, Oct 9 · 1" with no count; Earlier and Later show their count and no
//! "+", Earlier offers "Move all…"; a row's date says Upcoming's words ("due Today"); subtasks nest
//! only among Upcoming's own rows, and the title counts those rows.

use crate::list_support;

use list_support::*;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_ui::facts::{row_facts, FactsInput};
use moduo_tasks_ui::layout::Item;
use moduo_tasks_ui::list::{move_all_choices, move_all_name, HeaderAction};
use moduo_tasks_ui::{TasksIntent, TasksUi};

fn plain(id: &str) -> Task {
    Task {
        assignee_id: Some("u1".into()),
        status_category: Some(TaskStatusCategory::Todo),
        ..named(id, &format!("Task {id}"), "b1")
    }
}

/// Due on `month`-`day`, 2026 (the clock is Fri Oct 9).
fn due(id: &str, month: i8, day: i8) -> Task {
    Task {
        due_date: Some(format!("2026-{month:02}-{day:02}T00:00:00.000Z")),
        ..plain(id)
    }
}

fn mount() -> TasksUi {
    ui(
        vec![
            due("late", 10, 6),
            due("today", 10, 9),
            due("parent", 10, 12),
            Task {
                parent_id: Some("parent".into()),
                ..plain("child")
            },
            due("far", 11, 20),
        ],
        "upcoming",
    )
}

fn header(t: &TasksUi, key: &str) -> (String, usize) {
    t.list
        .items()
        .iter()
        .find_map(|i| match i {
            Item::Header {
                key: k,
                label,
                count,
                ..
            } if k == key => Some((label.clone(), *count)),
            _ => None,
        })
        .unwrap_or_else(|| panic!("no header {key}"))
}

fn action(t: &TasksUi, key: &str) -> HeaderAction {
    let (label, count) = header(t, key);
    t.list.header_action(key, count, &label, &t.ctx)
}

#[test]
fn a_day_header_is_its_name_and_a_quiet_line_without_a_count() {
    let t = mount();
    assert_eq!(header(&t, "today").0, "Today");
    assert_eq!(t.list.header_sub("today"), Some("· Fri, Oct 9 · 1"));
    assert!(!t.list.header_shows_count("today"));
    assert_eq!(header(&t, "day2").0, "Sun");
    assert_eq!(t.list.header_sub("day2"), Some("· Oct 11"));
    assert_eq!(
        action(&t, "today"),
        HeaderAction::Add {
            label: "Add a task to Today".into()
        }
    );
}

#[test]
fn earlier_and_later_count_their_work_and_take_no_new_task() {
    let mut t = mount();
    assert!(t.list.header_shows_count("earlier") && t.list.header_shows_count("later"));
    assert_eq!(header(&t, "earlier").1, 1);
    assert_eq!(header(&t, "later").1, 1);
    assert_eq!(action(&t, "earlier"), HeaderAction::MoveAll { count: 1 });
    assert_eq!(action(&t, "later"), HeaderAction::None);
    assert_eq!(move_all_name(1), "Move all 1 earlier tasks");
    // Move all… to Today: one move with one Undo.
    let menu = move_all_choices();
    assert_eq!(menu.labels(), ["Today", "Tomorrow", "Next week"]);
    run_choice(&mut t, &menu, "move-all-today");
    let moved: Vec<_> = t
        .take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::DropMany { writes, label } => Some((writes, label)),
            _ => None,
        })
        .collect();
    assert_eq!(moved.len(), 1);
    assert_eq!(moved[0].1, "Moved 1 task");
    assert_eq!(moved[0].0[0].task_id, "late");
    assert_eq!(
        moved[0].0[0].due_date,
        Some(Some("2026-10-09T00:00:00.000Z".into()))
    );
}

#[test]
fn a_viewer_gets_no_header_actions() {
    let mut t = mount();
    t.set_can_edit(false);
    assert_eq!(action(&t, "earlier"), HeaderAction::None);
    assert_eq!(action(&t, "today"), HeaderAction::None);
}

#[test]
fn a_row_says_upcomings_words_for_its_date() {
    let t = mount();
    let when = |id: &str| t.list.facts_of(id).unwrap().date.clone().map(|d| d.label);
    assert_eq!(when("today").as_deref(), Some("due Today"));
    assert_eq!(when("late").as_deref(), Some("Oct 6 · late"));
    assert_eq!(when("parent").as_deref(), Some("due Mon"));
}

#[test]
fn subtasks_nest_only_among_upcomings_rows_and_the_title_counts_the_rows() {
    let t = mount();
    // The undated subtask isn't Upcoming's: no chevron on its parent, and not counted.
    let parent = t.list.items().iter().find_map(|i| match i {
        Item::Task { facts, parent, .. } if facts.id == "parent" => Some(*parent),
        _ => None,
    });
    assert_eq!(parent, Some(None), "no chevron");
    assert_eq!(t.list.count_label().as_deref(), Some("4"));
}

#[test]
fn a_views_own_date_words_replace_the_rows_label() {
    let t = due("x", 10, 9);
    let input = FactsInput {
        when: Some("due 5:00 PM".into()),
        ..FactsInput::default()
    };
    let f = row_facts(&t, &input, &clock());
    assert_eq!(f.date.map(|d| d.label).as_deref(), Some("due 5:00 PM"));
}

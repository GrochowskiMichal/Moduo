//! NT-36 contract (AC15 its part): the Upcoming place lists dated tasks in day buckets (Earlier
//! first), ⌥← / ⌥→ move the cursor's task a day (a week with ⇧), and with nothing dated it says
//! so. React: `upcoming-view.tsx` (keys :258), `upcoming.ts`, `view-empty-states.tsx` :14.
//!
//! The trap: the buckets follow the device's day (the List's clock), never the UTC day.

use crate::list_support;

use list_support::*;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::layout::Item;
use moduo_tasks_ui::list::ListBody;
use moduo_tasks_ui::states::empty_words;
use moduo_tasks_ui::{TasksIntent, TasksUi};

/// Due on Oct `day`, 2026 (the clock is Oct 9).
fn due(id: &str, day: i8) -> Task {
    Task {
        assignee_id: Some("u1".into()),
        status_category: Some(TaskStatusCategory::Todo),
        due_date: Some(format!("2026-10-{day:02}T00:00:00.000Z")),
        ..named(id, &format!("Task {id}"), "b1")
    }
}

/// Group headers and task rows, in drawing order (`h:<key>`, `<task id>`).
fn lines(t: &TasksUi) -> Vec<String> {
    t.list
        .items()
        .iter()
        .filter_map(|i| match i {
            Item::Header { key, .. } => Some(format!("h:{key}")),
            Item::Task { facts, .. } => Some(facts.id.clone()),
            _ => None,
        })
        .collect()
}

#[test]
fn day_buckets_overdue_first() {
    let t = ui(
        vec![due("late", 7), due("tomorrow", 10), due("today", 9)],
        "upcoming",
    );
    let l = lines(&t);
    let at = |s: &str| l.iter().position(|x| x == s);
    let (earlier, today, tomorrow) = (
        at("h:earlier").expect("Earlier shows with work in it"),
        at("h:today").expect("Today always shows"),
        at("h:tomorrow").expect("Tomorrow always shows"),
    );
    assert!(earlier < today && today < tomorrow, "{l:?}");
    let late = at("late").unwrap();
    assert!(
        late > earlier && late < today,
        "the late task sits under Earlier"
    );
    assert!(at("h:day6").is_some(), "the seven days always show: {l:?}");
    assert!(at("h:later").is_none(), "Later only with work in it");
}

#[test]
fn alt_arrows_reschedule_by_a_day_with_shift_by_a_week() {
    let mut t = ui(vec![due("t", 10)], "upcoming");
    cursor(&mut t, "t");
    for k in [
        TaskKey::DayLater,
        TaskKey::WeekLater,
        TaskKey::DayEarlier,
        TaskKey::WeekEarlier,
    ] {
        t.key(k);
    }
    let got: Vec<(String, Option<Option<String>>)> = t
        .take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Drop(w) => Some((w.task_id, w.due_date)),
            _ => None,
        })
        .collect();
    let day = |d: &str| Some(Some(format!("2026-{d}T00:00:00.000Z")));
    assert_eq!(
        got,
        vec![
            ("t".to_string(), day("10-11")),
            ("t".to_string(), day("10-17")),
            ("t".to_string(), day("10-09")),
            ("t".to_string(), day("10-03")),
        ],
        "each move from where the task is now (the host doesn't apply them)"
    );
}

#[test]
fn the_alt_arrows_move_nothing_outside_upcoming() {
    let mut t = ui(vec![due("t", 10)], "b1");
    cursor(&mut t, "t");
    t.key(TaskKey::DayLater);
    assert!(t
        .take_intents()
        .iter()
        .all(|i| !matches!(i, TasksIntent::Drop(_))));
}

#[test]
fn the_empty_state() {
    let mut undated = due("u", 10);
    undated.due_date = None;
    let t = ui(vec![undated], "upcoming");
    let title = match t.list.body(&t.ctx) {
        ListBody::Empty { title, .. } => title,
        b => panic!("not empty: {b:?}"),
    };
    assert_eq!(empty_words(&title).0, "Nothing dated yet");
}

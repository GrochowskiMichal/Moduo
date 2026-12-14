//! Step 5a: the clock is a tracked input. A minute that moves no fact syncs nothing (the List
//! keeps its rows and facts, no surface's state is written); a minute that crosses an instant a
//! fact compares with (a scheduled time drifting) works the facts out again; midnight regroups.

use crate::list_support;

use jiff::civil::date;
use jiff::tz::TimeZone;
use list_support::*;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_ui::layout::Item;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::TasksUi;
use moduo_ui::rune::Tracked;

fn at(d: i8, h: i8, m: i8, s: i8) -> Clock {
    Clock {
        now: date(2026, 10, d)
            .at(h, m, s, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

/// Mine, open, due on Oct `day`, 2026 (the clock is Oct 9).
fn due(id: &str, day: i8) -> Task {
    Task {
        assignee_id: Some("u1".into()),
        status_category: Some(TaskStatusCategory::Todo),
        due_date: Some(format!("2026-10-{day:02}T00:00:00.000Z")),
        ..named(id, &format!("Task {id}"), "b1")
    }
}

/// Open, scheduled at this instant.
fn scheduled(id: &str, iso: &str) -> Task {
    Task {
        status_category: Some(TaskStatusCategory::Todo),
        scheduled_at: Some(iso.into()),
        ..named(id, &format!("Task {id}"), "b1")
    }
}

/// Every surface's write count: a quiet minute moves none of them.
fn versions(t: &TasksUi) -> Vec<u64> {
    vec![
        Tracked::version(&t.list),
        Tracked::version(&t.board),
        Tracked::version(&t.timeline),
        Tracked::version(&t.detail),
        Tracked::version(&t.rail),
        Tracked::version(&t.focus),
        Tracked::version(&t.project),
        Tracked::version(&t.trash),
        Tracked::version(&t.dialogs),
        Tracked::version(&t.views),
    ]
}

fn headers(t: &TasksUi) -> Vec<String> {
    t.list
        .items()
        .iter()
        .filter_map(|i| match i {
            Item::Header { key, .. } => Some(key.clone()),
            Item::Task { facts, .. } => Some(format!("  {}", facts.id)),
            _ => None,
        })
        .collect()
}

#[test]
fn a_minute_that_moves_no_fact_rebuilds_nothing() {
    let mut t = ui(
        vec![
            due("t1", 8),
            due("t2", 9),
            due("t3", 12),
            // Scheduled earlier today: it drifted already, and stays drifted.
            scheduled("t4", "2026-10-09T08:00:00Z"),
        ],
        "all",
    );
    let (built, before, order) = (t.list.facts_built(), versions(&t), rows(&t));
    let (clock_v, day_v) = (Tracked::version(&t.ctx.clock), Tracked::version(&t.ctx.day));
    assert!(t.set_clock(at(9, 12, 1, 0)), "the clock moved");
    assert_eq!(t.ctx.clock.now.minute(), 1);
    assert!(
        Tracked::version(&t.ctx.clock) > clock_v,
        "views reading the clock draw again"
    );
    assert_eq!(
        Tracked::version(&t.ctx.day),
        day_v,
        "views reading only the day don't"
    );
    assert_eq!(
        t.list.facts_built(),
        built,
        "no row's facts were worked out again"
    );
    assert_eq!(versions(&t), before, "no surface's state was written");
    assert_eq!(rows(&t), order);
    // A snapshot after it keeps the facts too: they still read right on the new minute.
    let snap = (**t.ctx.snapshot).clone();
    t.set_snapshot(std::sync::Arc::new(snap));
    assert_eq!(t.list.facts_built(), built);
}

#[test]
fn a_minute_crossing_a_scheduled_time_drifts_its_row() {
    let mut t = ui(vec![scheduled("t1", "2026-10-09T12:00:30Z")], "all");
    let drifted = |t: &TasksUi| t.list.facts_of("t1").unwrap().date.clone().unwrap().drifted;
    assert!(!drifted(&t), "not yet");
    let built = t.list.facts_built();
    assert!(t.set_clock(at(9, 12, 1, 0)));
    assert!(drifted(&t), "its time passed this minute");
    assert!(t.list.facts_built() > built);
    // Back across it (the clock set back): not drifted again.
    assert!(t.set_clock(at(9, 12, 0, 0)));
    assert!(!drifted(&t));
}

#[test]
fn midnight_regroups_the_day_buckets() {
    let mut t = ui(vec![due("t1", 10), due("t2", 11)], "upcoming");
    let before = headers(&t);
    assert!(
        before.contains(&"tomorrow".to_string()),
        "Oct 10 is tomorrow on Oct 9: {before:?}"
    );
    // The last minute of the day moves nothing.
    assert!(t.set_clock(at(9, 23, 59, 0)));
    assert_eq!(headers(&t), before);
    // Midnight: Oct 10 is today.
    let day_v = Tracked::version(&t.ctx.day);
    assert!(t.set_clock(at(10, 0, 0, 30)));
    assert!(Tracked::version(&t.ctx.day) > day_v, "the day moved");
    let after = headers(&t);
    let today = after
        .iter()
        .position(|h| h == "today")
        .expect("a Today bucket");
    assert_eq!(
        after.get(today + 1).map(String::as_str),
        Some("  t1"),
        "{after:?}"
    );
    assert_ne!(after, before);
}
